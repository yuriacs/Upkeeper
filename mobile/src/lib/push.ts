/*
 * Notificações no celular: pedido de amizade, convite para mesa, membro novo no grupo e partida de
 * torneio pronta. O token vem do serviço de push da Expo e vai para o servidor (/api/auth/me/push/).
 * Sem o projeto da Expo/Firebase configurado no build, getExpoPushTokenAsync falha: o app segue sem
 * avisos e a tela da conta mostra o motivo.
 */
import Constants from 'expo-constants'
import * as Device from 'expo-device'
import * as Notifications from 'expo-notifications'
import * as WebBrowser from 'expo-web-browser'
import { router } from 'expo-router'
import { Platform } from 'react-native'
import { readJSON, writeJSON } from '@site/storage'
import { api, SITE_URL } from './api'

const KEY = 'upkeeper-mobile:push'
type Saved = { on: boolean; token: string | null }

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
})

export const pushSaved = (): Saved => readJSON<Saved>(KEY, { on: true, token: null })

export type PushResult = 'ok' | 'denied' | 'unsupported' | 'unavailable'

/** Pede a permissão (se preciso), pega o token e manda ao servidor */
export async function enablePush(lang: string, ask = true): Promise<PushResult> {
  if (!Device.isDevice) return 'unsupported'
  if (Platform.OS === 'android')
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Upkeeper',
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: '#ecb93f',
    })
  let { status } = await Notifications.getPermissionsAsync()
  if (status !== 'granted' && ask) status = (await Notifications.requestPermissionsAsync()).status
  if (status !== 'granted') {
    writeJSON(KEY, { on: false, token: null })
    return 'denied'
  }
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId
  let token: string
  try {
    token = (await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)).data
  } catch {
    return 'unavailable'
  }
  await api.registerPush(token, lang)
  writeJSON(KEY, { on: true, token })
  return 'ok'
}

/** Desliga: tira o celular do servidor (também ao sair da conta) */
export async function disablePush(keepChoice = false) {
  const saved = pushSaved()
  if (saved.token) await api.unregisterPush(saved.token).catch(() => undefined)
  writeJSON(KEY, { on: keepChoice ? saved.on : false, token: null })
}

/** Tela que o toque no aviso abre: caminho do app ou "table:CODIGO" (a mesa abre no site) */
export function openFromNotification(url: unknown) {
  if (typeof url !== 'string' || !url) return
  if (url.startsWith('table:')) {
    void WebBrowser.openBrowserAsync(`${SITE_URL}/table/${encodeURIComponent(url.slice(6))}`)
    return
  }
  if (url.startsWith('/')) router.push(url as never)
}
