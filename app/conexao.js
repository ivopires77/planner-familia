// O login fica guardado no aparelho. Sem internet o Supabase não consegue renová-lo na hora, mas ele continua valendo:
// nesse caso a pessoa espera a conexão, em vez de ver a tela de e-mail e senha.
export const semRede = e => e?.name === 'AuthRetryableFetchError'
export function esperarRede(app) {
  app.innerHTML = '<main class="entrada"><img class="logo" src="logo.svg" alt="" width="88" height="88"><h1>Sem conexão</h1><p>Você continua conectado à sua conta. Assim que a internet voltar, o app abre sozinho.</p><button class="principal" type="button">Tentar de novo</button></main>'
  const abrir = () => location.reload()
  app.querySelector('button').onclick = abrir
  addEventListener('online', abrir)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) abrir() })
}
// Pede ao aparelho para não apagar o login guardado quando faltar espaço ou o app ficar dias sem uso.
export const guardarLogin = () => navigator.storage?.persist?.().catch(console.warn)
