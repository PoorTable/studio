// Runs only on the page that the one-time address shows.
import { keepSecret } from './secret.ts'

const secret = document.querySelector<HTMLMetaElement>('meta[name="studio-secret"]')
if (secret && keepSecret(secret.content)) location.replace('/')
