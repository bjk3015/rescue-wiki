export const sections = {
  specs: '제원', usage: '사용방법', maintenance: '정비방법', precautions: '주의사항',
  video: '영상', related: '관련 자료', other: '기타',
}
export const requestStates = { open: '접수', reviewing: '검토 중', resolved: '처리 완료', rejected: '반려' }
export const requestKinds = { error: '정보 오류', correction: '정보 수정 요청' }
export const defaultSettings = {
  title: '소방 구조장비 정보 통합관리 시스템', intro: '', organization: '', footer: '',
  copyright: '', corrections: true, view: 'cards', labelColumns: 3, labelSize: 32,
}
export type Settings = typeof defaultSettings
export const settingLengths = { title: 100, intro: 500, organization: 100, footer: 300, copyright: 300 }
export function validSettings(value: unknown): value is Settings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const settings = value as Settings
  return Object.keys(settings).length === Object.keys(defaultSettings).length
    && Object.entries(settingLengths).every(([key, max]) => {
      const text = settings[key as keyof typeof settingLengths]
      return typeof text === 'string' && text.length <= max && (key !== 'title' || Boolean(text.trim()))
    })
    && typeof settings.corrections === 'boolean' && ['cards', 'list'].includes(settings.view)
    && [2, 3, 4].includes(settings.labelColumns) && [25, 32, 40].includes(settings.labelSize)
}
export function seoulDay(now = Date.now()) {
  return new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
}
export const referenceFile = (id: string, version: string) => '/api/references/' + encodeURIComponent(id) + '/pdf?version=' + encodeURIComponent(version)
