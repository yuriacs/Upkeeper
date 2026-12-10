/*
 * Cadastro pelo app, com o mesmo desenho do site (frontend/src/lib/vault.ts e account.ts, explicado em
 * PRIVACIDADE.md): a senha não sai do celular, vai a auth_key derivada dela; o e-mail vai para o cofre
 * (perfil privado), cifrado aqui, e ao servidor só para virar impressão digital.
 *
 *   senha ──PBKDF2-SHA256 (600 mil rodadas)──► chave-mestra ──HKDF "upkeeper:auth"──► auth_key
 *   chave-mestra ──HKDF "upkeeper:vault-wrap"──► tranca a chave do cofre
 *   código de recuperação ──HKDF "upkeeper:recovery-wrap"──► tranca a mesma chave
 *   chave do cofre (aleatória) ──AES-256-GCM──► {"v":1,"email":...}
 *
 * Os rótulos, o formato (iv de 12 bytes + texto cifrado + tag de 16) e os AAD precisam ser iguais aos
 * do site: o cofre criado aqui é aberto no navegador com a senha ou o código de recuperação.
 */
import { Buffer } from '@craftzdog/react-native-buffer'
import { createCipheriv, hkdfSync, pbkdf2, randomBytes } from 'react-native-quick-crypto'

export const KDF_ITERATIONS = 600_000
const AAD_KEY = Buffer.from('upkeeper:vault-key:v1', 'utf8')
const AAD_DATA = Buffer.from('upkeeper:vault-data:v1', 'utf8')
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const hkdf = (ikm: Uint8Array, info: string) =>
  new Uint8Array(hkdfSync('sha256', Buffer.from(ikm), Buffer.alloc(0), Buffer.from(info, 'utf8'), 32))

function master(password: string, salt: string, iterations: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    pbkdf2(Buffer.from(password.normalize('NFC'), 'utf8'), Buffer.from(salt, 'base64'), iterations, 32, 'sha256', (err, out) => {
      if (err || !out) reject(err ?? new Error('pbkdf2'))
      else resolve(new Uint8Array(out))
    })
  })
}

/** AES-256-GCM no formato do WebCrypto: iv + texto cifrado + tag */
function seal(key: Uint8Array, plain: Uint8Array, aad: Uint8Array): string {
  const iv = new Uint8Array(randomBytes(12))
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(key), Buffer.from(iv))
  cipher.setAAD(Buffer.from(aad))
  const body = Buffer.concat([Buffer.from(cipher.update(Buffer.from(plain))), Buffer.from(cipher.final())])
  const tag = Buffer.from(cipher.getAuthTag())
  return b64(Buffer.concat([Buffer.from(iv), body, tag]))
}

/** Código de recuperação: 20 bytes em base32 Crockford, em grupos de 4 (como o site) */
function newRecoveryCode(): { code: string; bytes: Uint8Array } {
  const bytes = new Uint8Array(randomBytes(20))
  let bits = 0
  let value = 0
  let out = ''
  for (const b of bytes) {
    value = (value << 8) | b
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  return { code: out.match(/.{4}/g)!.join('-'), bytes }
}

export type Registration = {
  body: {
    username: string
    email: string
    auth_key: string
    salt: string
    vault: { key_by_secret: string; key_by_recovery: string; data: string }
  }
  recoveryCode: string
}

/** Tudo o que o cadastro manda ao servidor, e o código de recuperação para mostrar à pessoa */
export async function prepareRegistration(username: string, email: string, password: string): Promise<Registration> {
  const salt = b64(new Uint8Array(randomBytes(16)))
  const m = await master(password, salt, KDF_ITERATIONS)
  const authKey = hkdf(m, 'upkeeper:auth')
  const wrapKey = hkdf(m, 'upkeeper:vault-wrap')
  const vaultKey = new Uint8Array(randomBytes(32))
  const recovery = newRecoveryCode()
  const recoveryWrap = hkdf(recovery.bytes, 'upkeeper:recovery-wrap')
  const data = Buffer.from(JSON.stringify({ v: 1, email: email.trim() }), 'utf8')
  return {
    body: {
      username: username.trim(),
      email: email.trim(),
      auth_key: b64(authKey),
      salt,
      vault: {
        key_by_secret: seal(wrapKey, vaultKey, AAD_KEY),
        key_by_recovery: seal(recoveryWrap, vaultKey, AAD_KEY),
        data: seal(vaultKey, data, AAD_DATA),
      },
    },
    recoveryCode: recovery.code,
  }
}

/** A conferência de senha do site (o servidor não vê a senha) */
export function weakPassword(password: string, username: string, email: string): string | null {
  if (password.length < 8) return 'At least 8 characters.'
  if (/^\d+$/.test(password)) return 'Use letters too, not only numbers.'
  if ([username, email, email.split('@')[0]].some((v) => v && password.toLowerCase().includes(v.toLowerCase())))
    return 'The password can’t contain your username or email.'
  return null
}
