declare module 'qrcode-terminal' {
  interface GenerateOptions {
    small?: boolean;
  }
  interface QrcodeTerminal {
    generate(text: string, options?: GenerateOptions, callback?: (qr: string) => void): void;
  }
  const qrcode: QrcodeTerminal;
  export default qrcode;
}
