import type { VercelRequest, VercelResponse } from '@vercel/node'
import { head } from '@vercel/blob'
import { getRelaxAudioBlobPath } from './_signed.js'

/**
 * GET /api/audio-health?key=sm-audio-check-2026
 *
 * 只读诊断：确认 Blob Token、签名密钥和免费音频文件是否存在。
 * 不返回任何密钥值，只返回布尔和文件元信息。
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  if (String(req.query.key || '') !== 'sm-audio-check-2026') {
    return res.status(404).json({ error: 'Not found' })
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN || ''
  const pathname = getRelaxAudioBlobPath('seated-relaxation')
  const result: Record<string, unknown> = {
    hasBlobToken: !!token,
    hasSignSecret: !!process.env.AUDIO_SIGN_SECRET,
    audioOrigin: process.env.AUDIO_URL_ORIGIN || '(default https://wuxingme.cn)',
    pathname,
  }

  if (!pathname) {
    result.blob = { ok: false, error: 'unknown audio id' }
    return res.status(200).json(result)
  }

  try {
    const metadata = await head(pathname, { token })
    result.blob = {
      ok: true,
      size: metadata.size,
      contentType: metadata.contentType || null,
    }
  } catch (error) {
    result.blob = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }

  return res.status(200).json(result)
}
