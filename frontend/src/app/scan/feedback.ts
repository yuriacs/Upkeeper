/* Aviso de carta lida: um bipe curto (gerado na hora, sem arquivo de som) e uma vibração */

let audio: AudioContext | null = null

export function beep() {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
    const now = audio.currentTime
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(1320, now)
    osc.frequency.exponentialRampToValueAtTime(1760, now + 0.07)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14)
    osc.connect(gain).connect(audio.destination)
    osc.start(now)
    osc.stop(now + 0.15)
  } catch {
    /* sem áudio */
  }
}

/** O som só pode começar depois de um toque na tela (regra dos navegadores): chamar num clique */
export function unlockAudio() {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
  } catch {
    /* sem áudio */
  }
}

export function buzz() {
  try {
    navigator.vibrate?.(35)
  } catch {
    /* sem vibração (iPhone) */
  }
}
