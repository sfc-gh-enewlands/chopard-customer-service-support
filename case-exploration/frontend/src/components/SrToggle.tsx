import { useState } from 'react'
import { num } from './ui/format'
import './SrToggle.css'

/** Show or hide after-sales workshop repair records (AS-SR): ~30-day workshop cycles that dwarf every other case. */
export default function SrToggle({ on, onChange, count, unit = 'closed' }: { on: boolean; onChange: (v: boolean) => void; count?: number; unit?: string }) {
  return (
    <label className={`sr-toggle${on ? ' is-on' : ''}`} title="After Sales Services: boutique and WeChat repair intake records (subject SR-…), closed when the piece comes back from the workshop">
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <span className="sr-toggle-track" aria-hidden><span /></span>
      After Sales Services (SR)
      {count != null && <small>{num(count)} {unit}</small>}
    </label>
  )
}

const KEY = 'chopard-cc.include-sr'

/** One setting for every page (Overview, Time to Resolution, Open cases): off by default, remembered in the browser. */
export function useIncludeSr(): [boolean, (v: boolean) => void] {
  const [on, setOn] = useState(() => localStorage.getItem(KEY) === '1')
  const set = (v: boolean) => {
    localStorage.setItem(KEY, v ? '1' : '0')
    setOn(v)
  }
  return [on, set]
}
