import type { VercelRequest, VercelResponse } from '@vercel/node'
import QRCode from 'qrcode'

const WECHAT_NATIVE_CODE_PREFIX = 'weixin://wxpay/bizpayurl?'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const data = typeof req.query.data === 'string' ? req.query.data.trim() : ''
  if (!data || data.length > 1024 || !data.startsWith(WECHAT_NATIVE_CODE_PREFIX)) {
    return res.status(400).json({ error: 'Invalid payment code' })
  }

  try {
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
  } catch (error) {
    console.error('payment QR generation failed:', error)
    return res.status(500).json({ error: 'Payment QR generation failed' })
  }
}
