import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildVirtualOutTradeNo,
  buildVirtualPaymentParams,
  getVirtualOrderItemId,
  getVirtualProductId,
  parseVirtualPaymentProxyPlanId,
} from './_virtual-payment.js'
import { getPurchaseItem } from './_fulfillment.js'

test('published virtual product ids map to the purchase catalog', () => {
  assert.equal(getVirtualProductId('trial'), 'member_trial_7d')
  assert.equal(getVirtualProductId('monthly'), 'member_month_30d')
  assert.equal(getVirtualProductId('quarterly'), 'member_quarter_90d')
  assert.equal(getVirtualProductId('yearly'), 'member_year_365d')
  assert.equal(getVirtualProductId('points_3'), 'points_pack_3')
  assert.equal(getVirtualProductId('points_8'), 'points_pack_8')
  assert.equal(getVirtualProductId('points_22'), 'points_pack_22')
  assert.equal(getVirtualProductId('points_38'), 'points_pack_38')
  assert.equal(getVirtualProductId('points_90'), 'points_pack_90')
  assert.equal(getVirtualProductId('points_180'), 'points_pack_180')
  assert.throws(() => getVirtualProductId('not-a-product'), /尚未配置/)
})

test('virtual payment parameters contain the published product and signed payload', () => {
  const item = getPurchaseItem('trial')
  assert.ok(item)

  const result = buildVirtualPaymentParams(
    '00000000-0000-0000-0000-000000000001',
    item,
    'session-key',
    { offerId: '1450606533', env: 0, appKey: 'app-key' },
    '20260731123456789000',
  )
  const signData = JSON.parse(result.paymentParams.signData)

  assert.equal(result.outTradeNo, '20260731123456789000')
  assert.equal(result.paymentParams.mode, 'short_series_goods')
  assert.equal(signData.productId, 'member_trial_7d')
  assert.equal(signData.goodsPrice, 100)
  assert.equal(signData.offerId, '1450606533')
  assert.equal(result.paymentParams.paySig.length, 64)
  assert.equal(result.paymentParams.signature.length, 64)
  assert.notEqual(result.paymentParams.paySig, result.paymentParams.signature)
})

test('points packages sign their own virtual product and price', () => {
  const item = getPurchaseItem('points_22')
  assert.ok(item)

  const result = buildVirtualPaymentParams(
    '00000000-0000-0000-0000-000000000001',
    item,
    'session-key',
    { offerId: '1450606533', env: 0, appKey: 'app-key' },
    '20260731123456789000',
  )
  const signData = JSON.parse(result.paymentParams.signData)

  assert.equal(signData.productId, 'points_pack_22')
  assert.equal(signData.goodsPrice, 1800)
  assert.equal(signData.attach, JSON.stringify({
    u: '00000000-0000-0000-0000-000000000001',
    i: 'points_22',
  }))
})

test('virtual order numbers carry the product prefix for cross-checking', () => {
  const itemIds = [
    'trial', 'monthly', 'quarterly', 'yearly',
    'points_3', 'points_8', 'points_22', 'points_38', 'points_90', 'points_180',
  ]

  for (const itemId of itemIds) {
    const outTradeNo = buildVirtualOutTradeNo(itemId)
    assert.match(outTradeNo, /^[a-z0-9]+-[0-9a-f]{21}$/)
    assert.ok(outTradeNo.length <= 32)
    assert.equal(getVirtualOrderItemId(outTradeNo), itemId)
  }

  assert.equal(getVirtualOrderItemId('20260731123456789000000'), null)
})

test('legacy cloud proxy payload is decoded into virtual payment actions', () => {
  assert.deepEqual(
    parseVirtualPaymentProxyPlanId('xpay:create:trial::login-code'),
    {
      action: 'createVirtualOrder',
      planId: 'trial',
      loginCode: 'login-code',
      outTradeNo: '',
    },
  )
  assert.deepEqual(
    parseVirtualPaymentProxyPlanId('xpay:confirm:monthly:order-123:login-code'),
    {
      action: 'confirmVirtualOrder',
      planId: 'monthly',
      loginCode: 'login-code',
      outTradeNo: 'order-123',
    },
  )
  assert.equal(parseVirtualPaymentProxyPlanId('monthly'), null)
  assert.equal(parseVirtualPaymentProxyPlanId('xpay:confirm:monthly::login-code'), null)
})
