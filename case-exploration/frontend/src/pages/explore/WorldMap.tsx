import { useMemo, useState } from 'react'
import { ComposableMap, Geographies, Geography, Marker } from 'react-simple-maps'
import type { Feature, Geometry, GeoJsonObject } from 'geojson'
import countries from 'i18n-iso-countries'
import topology from 'world-atlas/countries-110m.json'
import { num, pct } from '../../components/ui/format'
import type { Perf } from './data'

export type CountryStat = Perf & { name: string; region: string }

// Markets too small for the 110m outlines are drawn as markers.
const SMALL: Record<string, [number, number]> = {
  HK: [114.17, 22.32], SG: [103.82, 1.35], MC: [7.42, 43.74], MO: [113.54, 22.2], BH: [50.56, 26.07], MU: [57.55, -20.35],
  MV: [73.5, 4.18], LI: [9.55, 47.17], MT: [14.38, 35.94], AD: [1.52, 42.51], KY: [-81.25, 19.31], SM: [12.46, 43.94],
}
const EMPTY = '#f2f2f3'

function shade(cases: number, max: number) {
  const t = Math.log1p(cases) / Math.log1p(max)
  const v = Math.round(226 - t * 150) // light grey -> charcoal, kept light for a clean read
  return `rgb(${v}, ${v + 1}, ${v + 3})`
}

export default function WorldMap({ stats, selected, onSelect }: { stats: CountryStat[]; selected: string | null; onSelect: (region: string | null) => void }) {
  const [hover, setHover] = useState<CountryStat | null>(null)
  const byIso = useMemo(() => Object.fromEntries(stats.map((s) => [s.label, s])), [stats])
  const max = Math.max(...stats.map((s) => s.cases))

  const fillFor = (s: CountryStat | undefined) => {
    if (!s) return EMPTY
    if (selected && s.region !== selected) return '#e4e5e6'
    if (selected) return s.breach != null && s.breach > 0.35 ? '#c9952a' : '#e3b339'
    return shade(s.cases, max)
  }
  const parse = (features: Feature<Geometry>[]) => features.filter((f) => f.id !== '010') // drop Antarctica

  return (
    <div className="ex-map">
      <ComposableMap projection="geoEqualEarth" projectionConfig={{ scale: 158, center: [12, 8] }} width={980} height={430} className="ex-map-svg">
        <Geographies geography={topology as unknown as GeoJsonObject} parseGeographies={parse}>
          {({ geographies }) =>
            geographies.map((geo) => {
              const iso = countries.numericToAlpha2(String(geo.id)) ?? ''
              const s = byIso[iso]
              return (
                <Geography
                  key={geo.rsmKey}
                  geography={geo}
                  fill={fillFor(s)}
                  stroke="#fefefe"
                  strokeWidth={0.5}
                  onMouseEnter={() => s && setHover(s)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => s && onSelect(selected === s.region ? null : s.region)}
                  className={s ? 'ex-geo is-data' : 'ex-geo'}
                />
              )
            })
          }
        </Geographies>
        {Object.entries(SMALL).map(([iso, coords]) => {
          const s = byIso[iso]
          if (!s) return null
          return (
            <Marker key={iso} coordinates={coords} onMouseEnter={() => setHover(s)} onMouseLeave={() => setHover(null)} onClick={() => onSelect(selected === s.region ? null : s.region)} className="ex-geo is-data">
              <circle r={2.2 + Math.sqrt(s.cases / max) * 6} fill={fillFor(s)} stroke="#fefefe" strokeWidth={0.8} />
            </Marker>
          )
        })}
      </ComposableMap>
      <div className={`ex-map-tip${hover ? ' is-on' : ''}`}>
        {hover ? (
          <>
            <strong>{hover.name}</strong>
            <span>{hover.region}</span>
            <span>{num(hover.cases)} cases · median {hover.median_h}h · breach {pct(hover.breach)}</span>
          </>
        ) : (
          <span>Hover a country · click to focus its region</span>
        )}
      </div>
    </div>
  )
}
