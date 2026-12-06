import { SunMoon } from 'lucide-react'
import { useState } from 'react'

type Theme = 'system' | 'light' | 'dark'
const storageKey = 'rescue-wiki-theme'

function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // 저장소를 사용할 수 없는 브라우저에서도 테마를 변경할 수 있다.
  }
  return 'system'
}

function applyTheme(theme: Theme) {
  if (theme === 'system') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
}

const initialTheme = readTheme()
applyTheme(initialTheme)

export function ThemeMenu() {
  const [theme, setTheme] = useState(initialTheme)

  function changeTheme(value: Theme) {
    applyTheme(value)
    setTheme(value)
    try {
      localStorage.setItem(storageKey, value)
    } catch {
      // 현재 페이지에는 선택한 테마를 계속 적용한다.
    }
  }

  return (
    <label className="theme-menu">
      <SunMoon size={18} aria-hidden="true" />
      <select aria-label="화면 테마" value={theme} onChange={(event) => changeTheme(event.target.value as Theme)}>
        <option value="system">시스템</option>
        <option value="light">라이트</option>
        <option value="dark">다크</option>
      </select>
    </label>
  )
}
