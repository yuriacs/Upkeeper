/*
 * Câmera traseira no <video> do scanner. Pede a melhor resolução que o celular der (letra pequena
 * do rodapé precisa de pixels), foco contínuo quando existe, e a lanterna quando o aparelho deixa.
 * Desliga com a aba escondida (libera a câmera e a bateria) e volta sozinha ao reabrir.
 */
import { useCallback, useEffect, useRef, useState } from 'react'

export type CameraStatus = 'starting' | 'live' | 'denied' | 'unsupported' | 'missing' | 'error'

type TorchCaps = MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] }

/** `video` vai no <video> da página (ref={camera.video}): o hook liga a câmera nele */
export function useCamera(deviceId: string) {
  const video = useRef<HTMLVideoElement>(null)
  const [status, setStatus] = useState<CameraStatus>('starting')
  const [torch, setTorchState] = useState<boolean | null>(null) // null = sem lanterna
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible')
  const [attempt, setAttempt] = useState(0)
  const track = useRef<MediaStreamTrack | null>(null)

  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => {
    if (!visible) return
    const el = video.current
    let stream: MediaStream | null = null
    let cancelled = false
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        // Sem HTTPS ou navegador antigo
        setStatus('unsupported')
        return
      }
      setStatus('starting')
      const size = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: deviceId ? { deviceId: { exact: deviceId }, ...size } : { facingMode: { ideal: 'environment' }, ...size },
        })
      } catch (err) {
        const name = err instanceof DOMException ? err.name : ''
        if (deviceId && name === 'OverconstrainedError') {
          // A câmera escolhida sumiu (outro aparelho): volta para a padrão
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, ...size } })
          } catch {
            /* cai no erro abaixo */
          }
        }
        if (!stream) {
          if (!cancelled)
            setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' ? 'missing' : 'error')
          return
        }
      }
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const t = stream.getVideoTracks()[0]
      track.current = t
      const caps = (t.getCapabilities?.() ?? {}) as TorchCaps
      setTorchState(caps.torch ? false : null)
      if (caps.focusMode?.includes('continuous'))
        t.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => undefined)
      if (!el) return
      el.srcObject = stream
      el.muted = true
      el.playsInline = true
      try {
        await el.play()
      } catch {
        /* alguns navegadores tocam sozinhos depois do autoplay */
      }
      if (!cancelled) setStatus('live')
    }
    void start()
    return () => {
      cancelled = true
      stream?.getTracks().forEach((t) => t.stop())
      track.current = null
      if (el) el.srcObject = null
    }
  }, [visible, deviceId, attempt])

  const setTorch = useCallback((on: boolean) => {
    const t = track.current
    if (!t) return
    t.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] })
      .then(() => setTorchState(on))
      .catch(() => setTorchState(null))
  }, [])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  return { video, status, torch, setTorch, retry }
}

/** Câmeras do aparelho (os nomes só aparecem depois da permissão) */
export async function listCameras(): Promise<{ id: string; label: string }[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return []
  const all = await navigator.mediaDevices.enumerateDevices()
  return all.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || `#${i + 1}` }))
}
