# Enviar os vídeos ao YouTube pelo computador

`npm run postar`, na pasta `videos`, sobe os vídeos aprovados e deixa cada um programado para o seu dia, às 19h de Brasília.
O YouTube publica sozinho, mesmo com o computador desligado. É gratuito.

## 1. Preparar o Google (só uma vez)

Use a conta do Google que é dona do canal. Os nomes dos botões podem mudar um pouco.

1. Abra o [Google Cloud](https://console.cloud.google.com/projectcreate) e crie um projeto chamado `Upkeeper Vídeos`.
2. Com ele selecionado, abra a [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) e
   clique em **Ativar**.
3. Abra o [Google Auth Platform](https://console.cloud.google.com/auth/overview) e clique em **Começar**:
   - nome do app: `Upkeeper Vídeos`; e-mail: o seu;
   - público: **Externo**.
4. Em **Branding**, preencha e salve (sem isso o botão do próximo passo fica apagado). Não envie logotipo: ele exige verificação.
   - página inicial: `https://www.upkeeper.online`
   - Política de Privacidade: `https://www.upkeeper.online/privacy`
   - domínio autorizado: `upkeeper.online`
5. Em **Público-alvo**, clique em **Publicar app**, para ficar "Em produção". Em "Teste", a autorização vence a cada 7 dias.
   Não precisa pedir verificação: o app é só para você.
6. Em **Clientes**, crie um do tipo **App para computador** e **baixe o JSON na hora**: depois o Google não mostra de novo.
7. Ponha o arquivo (`client_secret_....json`) na pasta `videos`. Ele fica fora do git: não mande para ninguém.

## 2. Autorizar o canal (só uma vez)

```
npm run postar -- --entrar
```

O navegador abre. Escolha a conta e o canal. No aviso de que o Google não verificou o app, clique em **Avançado** e continue:
o app é o seu. Deixe marcadas as duas permissões: enviar vídeos e comentar. A de comentar o Google só oferece junto com gerenciar
o canal (editar e apagar vídeos e comentários); a fábrica só a usa para escrever o comentário.

Para tirar o acesso depois: [conexões da conta Google](https://myaccount.google.com/connections).

## 3. No dia a dia

Todo domingo a tarefa agendada aprova e envia os vídeos dos próximos 14 dias. Até a hora marcada eles ficam privados: assista no
YouTube Studio e, se não gostar de algum, mude ou apague lá. Para um vídeo não subir, tire antes do calendário:
`npm run agenda -- tirar nome`. Para fazer à mão:

```
npm run postar -- --ver            # mostra título e descrição dos próximos 14 dias, sem enviar
npm run agenda -- aprovar nome     # só os aprovados sobem (aceita vários nomes)
npm run postar                     # envia os aprovados dos próximos 14 dias
npm run postar -- nome             # envia só esse
```

- O vídeo enviado aparece no calendário como "programado na rede", com o link, e sai de `postar/`. O original continua em `out/`.
- Se a internet cair, rode de novo: ele continua de onde parou e não sobe duas vezes.
- Depois de enviado, mudar o dia ou apagar é no YouTube Studio. Mudou lá? Anote: `npm run agenda -- publicar nome link AAAA-MM-DD`.
- O título vem de `titulo_youtube`, no roteiro, e ganha `#commander #mtg` se couber. A descrição junta a `legenda` e o texto
  padrão do canal.
- A hora fica em `regras.hora`, no `calendario.json`. Os vídeos vão marcados como "não é para crianças".

## 4. Comentário automático

O YouTube não aceita comentário em vídeo privado, então ele entra depois que o vídeo vai ao ar. Para ligar (só uma vez):

```
npm run comentar -- --agendar
```

O Windows passa a conferir todo dia às 19h10 e às 20h10. Computador desligado na hora? Ele comenta quando você ligar, em vídeos de
até 7 dias. O resultado da última vez fica em `videos/.youtube-comentarios.txt`. `npm run comentar` faz na hora.

- O texto fica em `regras.comentario`, no `calendario.json`.
- Só entram os vídeos que têm o link no calendário. Postou à mão? `npm run agenda -- publicar nome link AAAA-MM-DD`.
- Fixar o comentário é só à mão, e link em comentário de Shorts não é clicável (regra do YouTube).
- Para desligar: Agendador de Tarefas do Windows, tarefa `Upkeeper comentarios`.
