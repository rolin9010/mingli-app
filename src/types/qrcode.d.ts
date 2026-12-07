declare module 'qrcode' {
  interface ToDataUrlOptions {
    width?: number
    margin?: number
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H'
    color?: {
      dark?: string
      light?: string
    }
  }

  const QRCode: {
    toDataURL(text: string, options?: ToDataUrlOptions): Promise<string>
  }

  export default QRCode
}
