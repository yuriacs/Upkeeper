import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, Mic } from 'lucide-react'
import { api } from '../lib/api'
import { useT } from '../lib/i18n'
import { ProviderLogo } from './SocialButtons'

/**
 * Botões ligados ao servidor do Upkeeper no Discord (backend/accounts/discord_posts.py). Só aparecem
 * quando o servidor tem o bot configurado (discord_posts em /api/auth/oauth/providers/).
 */
export function useDiscordPosts(): boolean {
  const providers = useQuery({ queryKey: ['oauth-providers'], queryFn: api.oauthProviders, staleTime: 3_600_000 })
  return !!providers.data?.discord_posts
}

function errorText(t: ReturnType<typeof useT>, code: string): string {
  const texts: Record<string, string> = {
    too_soon: t('You already called people a moment ago. Try again later.'),
    full: t('The table is full.'),
    started: t('The game has already started.'),
    friends_only: t('Friends-only tables are not posted on Discord.'),
    not_public: t('Practice and tournament tables are not posted on Discord.'),
    not_seated: t('Sit at the table first.'),
    practice: t('Practice tables have no voice room.'),
    bad_image: t('Could not send this image.'),
  }
  return texts[code] ?? t('Could not post on Discord. Try again in a moment.')
}

const DISCORD = 'inline-flex items-center gap-1.5 rounded-md bg-[#5865F2] px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-[#4f5bdc] disabled:opacity-50'

/** "Chamar no Discord": posta a mesa no #procurando-mesa, marcando quem quer ser chamado */
export function DiscordLfgButton({ code }: { code: string }) {
  const t = useT()
  const on = useDiscordPosts()
  const call = useMutation({ mutationFn: () => api.discordLfg(code) })
  // A aba abre já no clique (senão o navegador bloqueia) e vai para o canal quando o site responde
  const voice = useMutation({
    mutationFn: async () => {
      const tab = window.open('about:blank', '_blank')
      try {
        const { url } = await api.discordVoice(code)
        if (tab) tab.location.href = url
        else window.location.href = url
        return url
      } catch (err) {
        tab?.close()
        throw err
      }
    },
  })
  if (!on) return null
  return (
    <div className="space-y-1.5 border-t border-line px-4 py-3">
      <p className="text-xs text-parchment/55">
        {t('Not enough friends online? Call players in the Upkeeper Discord server (your username shows there).')}
      </p>
      <div className="flex flex-wrap gap-2">
        <button onClick={() => call.mutate()} disabled={call.isPending || call.isSuccess} className={DISCORD}>
          {call.isSuccess ? <Check className="h-4 w-4" aria-hidden /> : <ProviderLogo provider="discord" />}
          {call.isSuccess ? t('Posted on Discord') : t('Call players on Discord')}
        </button>
        <button onClick={() => voice.mutate()} disabled={voice.isPending} className={DISCORD}>
          <Mic className="h-4 w-4" aria-hidden />
          {voice.data ? t('Open the voice room') : t('Create a voice room')}
        </button>
      </div>
      {call.isError && <p className="text-xs text-red-400">{errorText(t, call.error.message)}</p>}
      {voice.isError && (
        <p className="text-xs text-red-400">
          {['not_seated', 'practice'].includes(voice.error.message)
            ? errorText(t, voice.error.message)
            : t('Could not create the voice room now. Try again in a moment.')}
        </p>
      )}
      <p className="text-[0.7rem] text-parchment/45">
        {t('A voice channel just for this table in the Upkeeper server. It disappears when the table closes.')}
      </p>
    </div>
  )
}

/** "Postar no Discord": manda a imagem pronta para o #resultados-e-replays */
export function DiscordShareButton({ kind, blob }: { kind: 'summary' | 'recap'; blob: Blob | null }) {
  const t = useT()
  const on = useDiscordPosts()
  const share = useMutation({ mutationFn: () => api.discordShare(kind, blob!) })
  if (!on) return null
  return (
    <>
      <button
        onClick={() => share.mutate()}
        disabled={!blob || share.isPending || share.isSuccess}
        className={DISCORD}
        title={t('Posts the image in the Upkeeper Discord server, with your username')}
      >
        {share.isSuccess ? <Check className="h-4 w-4" aria-hidden /> : <ProviderLogo provider="discord" />}
        {share.isSuccess ? t('Posted on Discord') : t('Post on Discord')}
      </button>
      {share.isError && <p className="w-full text-center text-xs text-red-400">{errorText(t, share.error.message)}</p>}
    </>
  )
}
