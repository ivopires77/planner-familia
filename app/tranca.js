// Pede o Face ID (ou a digital, ou o código do aparelho) para mostrar o app. A escolha vale para este aparelho.
// É uma tranca de tela: quem protege os dados continuam sendo o login e as regras do banco.
// Um reconhecimento vale 1 hora para os quatro apps deste endereço: Planner, Finanças, Cifras e Sermões (faceid.js deles).
const CHAVE = 'tranca', LIBERADA = 'tranca-liberada', ESPERA = 3600000
const ler = k => { try { return localStorage.getItem(k) } catch { return null } }
const aleatorio = n => crypto.getRandomValues(new Uint8Array(n))
const paraTexto = b => btoa(String.fromCharCode(...new Uint8Array(b)))
const paraBytes = t => Uint8Array.from(atob(t), c => c.charCodeAt(0))

export const passouTempo = (liberou, agora) => !liberou || agora - liberou >= ESPERA || agora < liberou
const liberar = () => { try { localStorage.setItem(LIBERADA, Date.now()) } catch (e) { console.warn(e) } }
// Bit 2 dos sinais: o aparelho reconheceu a pessoa, e não só um toque na tela.
export const reconheceu = dados => (new Uint8Array(dados)[32] & 4) !== 0

export const podeTrancar = () => !!window.PublicKeyCredential && !!navigator.credentials
export const trancaLigada = () => !!ler(CHAVE)
export async function ligarTranca(nome) {
  // O mesmo código por aparelho faz a chave nova substituir a antiga, sem acumular nas Senhas.
  const aparelho = ler('tranca-aparelho') ?? paraTexto(aleatorio(16))
  let c
  try {
    c = await navigator.credentials.create({ publicKey: {
      challenge: aleatorio(32), rp: { name: nome }, user: { id: paraBytes(aparelho), name: nome, displayName: nome },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' }, timeout: 60000 } })
  } catch (e) {
    console.warn(e)
    throw new Error(e.name === 'NotAllowedError' ? 'O Face ID não foi confirmado. Tente de novo.' : 'Este aparelho não deixou ligar o Face ID. Veja se o Face ID e as Senhas do iCloud estão ligados.')
  }
  localStorage.setItem('tranca-aparelho', aparelho)
  localStorage.setItem(CHAVE, paraTexto(c.rawId))
  liberar()
}
export const desligarTranca = () => localStorage.removeItem(CHAVE)

let sair, esquecer = false, aberta = null, tentativa = null
// Quem entra com a senha porque perdeu a chave não pode ficar preso nela.
export const aoSairDaConta = () => { if (esquecer) desligarTranca() }

async function conferir() {
  tentativa?.abort()
  const t = tentativa = new AbortController()
  const r = await navigator.credentials.get({ signal: t.signal, publicKey: { challenge: aleatorio(32), userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: paraBytes(ler(CHAVE)), transports: ['internal'] }] } })
  if (!reconheceu(r.response.authenticatorData)) throw new Error('sem reconhecimento')
}
// Só termina quando a pessoa é reconhecida. Chamadas repetidas esperam pela mesma tela.
export function pedirTranca() {
  if (!aberta && (!trancaLigada() || !passouTempo(+ler(LIBERADA), Date.now()))) return Promise.resolve()
  return aberta ??= new Promise(pronto => {
    const d = document.createElement('dialog')
    d.className = 'tranca'
    d.setAttribute('aria-label', 'App trancado')
    d.innerHTML = `<div><img class="logo" src="logo.svg" alt="" width="88" height="88"><h1>${document.title}</h1><p role="status"></p><button type="button" class="principal largo">Abrir com Face ID</button><button type="button" class="largo">Entrar com a senha</button><p class="nota">Entrar com a senha desliga o Face ID neste app. Depois é só ligar de novo em Ajustes.</p></div>`
    const [abrir, senha] = d.querySelectorAll('button'), recado = d.querySelector('[role=status]')
    const tentar = async automatica => {
      recado.textContent = ''
      try { await conferir() } catch (e) {
        console.warn(e)
        // O iPhone pode recusar o pedido automático; aí basta tocar no botão.
        if (!automatica && e.name !== 'AbortError') recado.textContent = 'Não reconheci. Tente de novo.'
        return
      }
      liberar(); aberta = null; d.remove(); pronto()
    }
    abrir.onclick = () => tentar(false)
    senha.onclick = async () => {
      senha.disabled = esquecer = true
      try { await sair(); desligarTranca(); location.reload() } catch (e) {
        console.warn(e); senha.disabled = esquecer = false
        recado.textContent = 'Não consegui sair da conta. Veja a internet e tente de novo.'
      }
    }
    d.addEventListener('cancel', e => e.preventDefault())
    d.addEventListener('close', () => { if (d.isConnected) d.showModal() })
    document.body.append(d); d.showModal(); tentar(true)
  })
}
// Também pede ao voltar para o app, se a última liberação já passou de 1 hora.
export function vigiarTranca(sairDaConta) {
  sair = sairDaConta
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pedirTranca() })
}
export const cartaoTranca = () => `<section class="cartao"><h2>Abrir com Face ID</h2>${trancaLigada() ? '<p>Ligado neste app. Depois de confirmar, ele fica liberado por 1 hora.</p><button class="largo" data-a="desligar-tranca">Desligar</button>'
  : podeTrancar() ? '<p>Peça o Face ID para mostrar este app. O celular vai oferecer salvar uma chave de acesso: toque em Continuar.</p><button class="principal largo" data-a="ligar-tranca">Ligar Face ID</button><p class="nota">Vale só para este app, neste aparelho. Se o Face ID falhar, o celular aceita o código dele.</p>'
  : '<p>Este aparelho não oferece o Face ID para sites.</p>'}</section>`
