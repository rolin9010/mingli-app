import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createClient } from '@supabase/supabase-js'
import QRCode from 'qrcode'
import { getWxPayConfig, wxpayRequest, genOutTradeNo } from './_wxpay.js'
import { buildAttach, getPurchaseEligibilityError, getPurchaseItem } from './_fulfillment.js'
import { createMiniProgramOrder } from './_miniprogram-order.js'

const WECHAT_NATIVE_CODE_PREFIX = 'weixin://wxpay/bizpayurl?'

async function servePaymentQr(req: VercelRequest, res: VercelResponse) {
  const data = typeof req.query.data === 'string' ? req.query.data.trim() : ''
  if (!data || data.length > 1024 || !data.startsWith(WECHAT_NATIVE_CODE_PREFIX)) {
    return res.status(400).json({ error: 'Invalid payment code' })
  }
  const png = await QRCode.toBuffer(data, {
    width: 480,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#FFFFFF' },
  })
  res.setHeader('Content-Type', 'image/png')
  res.setHeader('Cache-Control', 'private, no-store, max-age=0')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  return res.status(200).send(png)
}

/**
 * POST /api/pay/create-order
 *
 * Body: { planId/itemId: string, payType: 'native'|'h5'|'jsapi', openid?: string }
 *
 * 鉴权：Authorization: Bearer <supabase-access-token>
 *
 * 返回：
 *  native  → { outTradeNo, codeUrl }         （前端展示二维码）
 *  h5      → { outTradeNo, h5Url }            （前端跳转 h5Url）
 *  jsapi   → { outTradeNo, jsapiParams }      （小程序调 wx.requestPayment）
 */

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if ((req.method === 'GET' || req.method === 'HEAD') && req.query.action === 'qr') {
    try {
      return await servePaymentQr(req, res)
    } catch (error) {
      console.error('payment QR generation failed:', error)
      return res.status(500).json({ error: 'Payment QR generation failed' })
    }
  }

  res.setHeader('Access-Control-Allow-Origin', process.env.ALLOWED_ORIGIN ?? '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
  if (req.method === 'OPTIONS') return res.status(200).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  // ── 1. 鉴权 ──
  const token = (req.headers.authorization ?? '').replace('Bearer ', '')
  if (!token) return res.status(401).json({ error: '未登录' })

  const supabaseUrl = process.env.SUPABASE_URL!
  const serviceKey = process.env.SUPABASE_SERVICE_KEY!
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })

  const { data: { user }, error: authErr } = await supabase.auth.getUser(token)
  if (authErr || !user) return res.status(401).json({ error: '登录已失效' })

  // ── 2. 参数 ──
  const { planId, itemId, payType, openid } = req.body as {
    planId?: string
    itemId?: string
    payType?: 'native' | 'h5' | 'jsapi' | 'jsapi_web'
    openid?: string
  }

  const purchaseId = itemId ?? planId ?? ''
  const item = getPurchaseItem(purchaseId)
  if (!item) return res.status(400).json({ error: '无效商品' })
  if (!payType || !['native', 'h5', 'jsapi', 'jsapi_web'].includes(payType)) {
    return res.status(400).json({ error: '无效支付类型' })
  }
  if (payType === 'jsapi' && !openid) return res.status(400).json({ error: 'JSAPI 支付需要 openid' })

  if (item.kind === 'membership' && item.id === 'trial') {
    const { data: usedTrial, error: eligibilityError } = await supabase
      .from('memberships')
      .select('id')
      .eq('user_id', user.id)
      .eq('plan', 'trial')
      .limit(1)
      .maybeSingle()

    if (eligibilityError) {
      console.error('trial eligibility check error:', eligibilityError.message)
      return res.status(500).json({ error: '暂时无法确认试用资格，请稍后重试' })
    }

    const purchaseEligibilityError = getPurchaseEligibilityError(item, !!usedTrial)
    if (purchaseEligibilityError) {
      return res.status(409).json({ error: purchaseEligibilityError })
    }
  }

  const { mchid, notifyUrl } = getWxPayConfig()
  const outTradeNo = genOutTradeNo()
  const attach = buildAttach(user.id, item)

  // ── 3. 调微信下单 ──
  try {
    if (payType === 'jsapi_web') {
      const { data: binding } = await supabase
        .from('user_bindings')
        .select('wechat_openid')
        .eq('user_id', user.id)
        .maybeSingle()
      if (!binding?.wechat_openid) {
        return res.status(409).json({
          error: '当前账号未绑定微信支付身份',
          code: 'JSAPI_UNAVAILABLE',
        })
      }
      const order = await createMiniProgramOrder(user.id, binding.wechat_openid, item)
      return res.status(200).json(order)
    }

    if (payType === 'native') {
      // Native 支付（生成二维码）
      const result = await wxpayRequest<{ code_url: string }>('POST', '/v3/pay/transactions/native', {
        appid: process.env.WX_APPID ?? 'wxce6d9e5883f89cb7',
        mchid,
        description: `元气文化 - ${item.label}`,
        out_trade_no: outTradeNo,
        notify_url: notifyUrl,
        amount: { total: item.priceFen, currency: 'CNY' },
        attach,
      })

      return res.status(200).json({ outTradeNo, codeUrl: result.code_url })

    } else if (payType === 'h5') {
      // H5 支付（微信外浏览器）
      const result = await wxpayRequest<{ h5_url: string }>('POST', '/v3/pay/transactions/h5', {
        appid: process.env.WX_APPID ?? 'wxce6d9e5883f89cb7',
        mchid,
        description: `元气文化 - ${item.label}`,
        out_trade_no: outTradeNo,
        notify_url: notifyUrl,
        amount: { total: item.priceFen, currency: 'CNY' },
        scene_info: {
          payer_client_ip: (req.headers['x-forwarded-for'] as string)?.split(',')[0] ?? '127.0.0.1',
          h5_info: { type: 'Wap', app_name: '元气文化', app_url: 'https://wuxingme.cn' },
        },
        attach,
      })

      return res.status(200).json({ outTradeNo, h5Url: result.h5_url })

    } else {
      return res.status(200).json(await createMiniProgramOrder(user.id, openid!, item))
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : '下单失败'
    console.error('create-order error:', msg)
    return res.status(500).json({ error: msg })
  }
}
