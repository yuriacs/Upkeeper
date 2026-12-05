// A versão ESM do tesseract.js (dist/) não traz tipos próprios: são os mesmos do pacote
declare module 'tesseract.js/dist/tesseract.esm.min.js' {
  const Tesseract: typeof import('tesseract.js')
  export default Tesseract
}
