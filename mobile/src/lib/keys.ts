/*
 * A senha nunca vai para o servidor: vai a auth_key derivada dela, igual ao site
 * (frontend/src/lib/vault.ts, desenho em PRIVACIDADE.md):
 *   senha ──PBKDF2-SHA256 (rodadas e salt da conta)──► chave-mestra ──HKDF "upkeeper:auth"──► auth_key
 * Aqui com o PBKDF2 nativo (react-native-quick-crypto): em JavaScript puro levaria vários segundos.
 * O app não abre o cofre do perfil privado (o e-mail fica só no site).
 */
import { Buffer } from '@craftzdog/react-native-buffer'
import { hkdfSync, pbkdf2 } from 'react-native-quick-crypto'

export function deriveAuthKey(password: string, salt: string, iterations: number): Promise<string> {
  return new Promise((resolve, reject) => {
    pbkdf2(Buffer.from(password.normalize('NFC'), 'utf8'), Buffer.from(salt, 'base64'), iterations, 32, 'sha256', (err, master) => {
      if (err || !master) return reject(err ?? new Error('pbkdf2'))
      try {
        const auth = hkdfSync('sha256', master, Buffer.alloc(0), Buffer.from('upkeeper:auth', 'utf8'), 32)
        resolve(Buffer.from(auth).toString('base64'))
      } catch (e) {
        reject(e)
      }
    })
  })
}
