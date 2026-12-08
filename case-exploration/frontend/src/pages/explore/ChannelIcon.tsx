import type { IconType } from 'react-icons'
import { SiFacebook, SiInstagram, SiKakaotalk, SiLine, SiWechat, SiWhatsapp } from 'react-icons/si'
import { Globe, Mail, MessageCircle, Store } from 'lucide-react'

type AnyIcon = IconType | typeof Mail

const RAW: Record<string, AnyIcon> = {
  'Boutique Visit': Store, Boutique: Store, 'In Store': Store,
  Email: Mail, 'E-mail': Mail, 'Email - Client Service': Mail,
  WeChat: SiWechat, WhatsApp: SiWhatsapp, Whatsapp: SiWhatsapp,
  LINE: SiLine, KakaoTalk: SiKakaotalk, Instagram: SiInstagram, Facebook: SiFacebook, 'Live Chat': MessageCircle,
  'Web Form': Globe,
}

const OTHER_MESSAGING: AnyIcon[] = [SiLine, SiKakaotalk, SiInstagram, SiFacebook]

/** Icon for a clean channel or a raw Salesforce Origin value (locale codes are web-form submissions). */
export function ChannelIcon({ name, size = 15 }: { name: string; size?: number }) {
  if (name === 'Other Messaging') {
    return (
      <span className="ex-icon-stack" aria-hidden>
        {OTHER_MESSAGING.map((I, i) => (
          <I key={i} size={size - 3} />
        ))}
      </span>
    )
  }
  const Icon = RAW[name] ?? Globe
  return (
    <span className="ex-icon" aria-hidden>
      <Icon size={size} strokeWidth={1.5} />
    </span>
  )
}

export function ChannelLabel({ name }: { name: string }) {
  return (
    <span className="ex-channel">
      <ChannelIcon name={name} />
      {name}
    </span>
  )
}
