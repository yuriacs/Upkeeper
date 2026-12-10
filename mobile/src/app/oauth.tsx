/*
 * upkeeper://oauth?...: a volta do Google/Discord, repassada pela página do site. Quem completa o
 * login é a tela de login (openAuthSessionAsync recebe o mesmo endereço); esta só sai do caminho.
 */
import { Redirect } from 'expo-router'
import { useAuth } from '@/lib/auth'

export default function OAuthReturn() {
  const { user } = useAuth()
  return <Redirect href={user ? '/' : '/login'} />
}
