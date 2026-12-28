export const printOptions = {
  format: 'A4', preferCSSPageSize: true, printBackground: true, displayHeaderFooter: true,
  margin: { top: '15mm', left: '15mm', right: '15mm', bottom: '23mm' },
  headerTemplate: '<span></span>', timeout: 15_000, waitForFonts: true,
} as const

export const printReadiness = `(async () => {
          await document.fonts.load('400 11pt Pretendard');
          await document.fonts.ready;
          await Promise.all(Array.from(document.images, image => image.decode()));
          // A4 297mm less the existing 15mm top and 23mm bottom margins.
          // Measure at the same 180mm width used by the printed body.
          const ruler = document.createElement('div');
          ruler.style.cssText = 'position:absolute;visibility:hidden;height:259mm;width:1px';
          document.body.append(ruler);
          const pageHeight = ruler.getBoundingClientRect().height;
          ruler.remove();
          const first = document.querySelector('.equipment-first-page');
          if (first) {
            // The cover is the flexible part of page one; retain readable specifications.
            const available = pageHeight - (first.getBoundingClientRect().top - document.body.getBoundingClientRect().top) - 8;
            const cover = first.querySelector('.cover');
            if (cover && first.getBoundingClientRect().height > available) {
              const height = cover.getBoundingClientRect().height;
              cover.style.height = Math.max(pageHeight * .11, height - (first.getBoundingClientRect().height - available) - 4) + 'px';
            }
            if (first.getBoundingClientRect().height > available) {
              const scale = Math.max(.78, (available - 4) / first.getBoundingClientRect().height);
              first.style.zoom = String(scale);
            }
            if (first.getBoundingClientRect().height > available + 1)
              throw new Error('장비 기본정보와 제원이 A4 첫 쪽에 들어가지 않습니다. 제원 내용을 확인하세요.');
          }
          for (const item of document.querySelectorAll('.pdf-section, .print-item, li, tr')) {
            const height = item.getBoundingClientRect().height;
            if (item.matches('tr') && height > pageHeight * .75) item.classList.add('print-splittable');
            else if (item.matches('.pdf-section') && height > 0 && height <= pageHeight * .96) item.classList.add('keep-together');
            else if (!item.matches('tr') && height > 0 && height <= pageHeight * .75) item.classList.add('keep-together');
          }
          return document.fonts.check('400 11pt Pretendard') && [...document.fonts].some(font => font.status === 'loaded');
        })()`
