import Image from 'next/image'
import styles from './avatar.module.css'

/** `<Avatar name="Ana Lima" />` shows AL. With `image="/people/ana.jpg"`, a file in `public/`, it shows the picture. */
export function Avatar({ name, image }: { name: string; image?: string }) {
  if (image) return <Image src={image} alt={name} width={96} height={96} className={styles.avatar} />
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => [...word][0]).join('').toUpperCase()
  return <span role="img" aria-label={name} className={styles.avatar}>{initials}</span>
}
