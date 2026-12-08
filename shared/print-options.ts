export const printOptions = {
  format: 'A4', preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true,
  margin: { top: '15mm', left: '15mm', right: '15mm', bottom: '23mm' },
  headerTemplate: '<span></span>', timeout: 15_000, waitForFonts: true,
} as const

export const printReadiness = `(async () => {
          await document.fonts.load('400 11pt Pretendard');
          await document.fonts.ready;
          await Promise.all(Array.from(document.images, image => image.decode()));
          return document.fonts.check('400 11pt Pretendard') && [...document.fonts].some(font => font.status === 'loaded');
        })()`
