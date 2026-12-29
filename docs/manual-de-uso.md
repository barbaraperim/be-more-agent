# Manual do BMO

Como usar, carregar e cuidar do BMO no dia a dia. Tudo se faz com os botões dele ou com a
voz: não precisa de teclado, mouse nem computador.

> Para quem monta ou mantém o BMO: a instalação e o checklist técnico estão em
> [raspberry-pi.md](raspberry-pi.md), e o dia a dia do aparelho (atualizar, manutenção,
> entrega) em [production.md](production.md). Este manual é para quem usa.

## 1. Os botões

| Botão                | No rosto do BMO                                          | Dentro do jogo                                       |
| -------------------- | -------------------------------------------------------- | ---------------------------------------------------- |
| Cruz amarela (setas) | cima: música · baixo: fotos · ◀ vídeos · ▶ configurações | andar, escolher nos menus                            |
| Vermelho (A)         | **segure e fale** com o BMO                              | conversar, ler, abrir portas, avançar, confirmar     |
| Verde (B)            | interromper o BMO enquanto ele pensa ou fala             | cancelar; sem nada aberto, volta para o rosto do BMO |
| Triângulo azul       | **toque**: abre o jogo · **segure**: carinha de sono     | toque: menu do BMO · segure: pausa (salvar, opções)  |

Regra geral em todas as telas: **vermelho confirma, verde volta**. Quando a tela mostra
"▲", é um toque no triângulo; "segure ▲" é segurar por meio segundo.

Segurar o triângulo no rosto só liga e desliga a carinha de sono: para o BMO descansar de
verdade, veja "Descansar não é desligar" (seção 2).

### Volume

▶ → **Volume**: ◀ abaixa e ▶ aumenta, de 10 em 10%. A cada mudança o BMO faz um "bi-bip" no
volume novo, e **A** toca o bi-bip de novo. Vale para tudo: a voz do BMO, o jogo, as músicas e
o Spotify. Em 0% ele fica sem som.

## 2. Ligar e desligar

**Ligar:** conecte a energia (seção 3). O BMO liga sozinho e, depois de alguns instantes, aparece o
rosto dele. Não precisa apertar nada.

**Desligar:** ▶ (Configurações) → **Energia** → **Desligar**. O BMO pergunta se é para
dormir; escolha **Boa noite, BMO** com ◀ ▶ e confirme com o vermelho. Ele guarda tudo antes
de apagar. Também dá para dizer "desliga o BMO", mas ele só abre a pergunta: desligar sempre
precisa de um botão.

- **Espere a tela apagar antes de tirar a energia.** Tirar o cabo com ele ligado
  normalmente não perde nada (os saves são guardados com cópia), mas é melhor evitar.
- **Reiniciar** fica no mesmo menu, para quando algo parecer travado.
- Se a pergunta ficar muito tempo parada, o BMO esquece e pergunta de novo. É de propósito.

### Descansar não é desligar

Quando ninguém mexe nele por um tempo, o BMO fecha os olhos e a tela escurece. Ele continua
ligado, e a música continua tocando (um vídeo fecha; enquanto um vídeo passa, ele não
descansa sozinho). **Qualquer botão** acorda o BMO; esse primeiro toque só acorda, não faz
mais nada.

- Para ele descansar agora: "BMO, vai descansar" ou ▶ → **Descanso** → **Descansar agora**.
- Para mudar o tempo: ▶ → **Descanso** → **Descansar sozinho**: Nunca, 5, 10, 15 ou 30 min.

## 3. Energia e recarga

> **Pendente:** esta seção depende do power bank (BE-11) e da posição da porta de recarga
> na carcaça (BE-74), que ainda não foram definidos. Completar com: qual cabo e carregador
> usar, onde fica a porta, quanto tempo leva para carregar, quanto tempo dura a bateria, e
> como saber que a bateria está acabando.

Enquanto isso, o que já vale:

- Use o carregador que veio com o BMO. Com um carregador fraco ele fica lento e o
  diagnóstico (`bmo.sh diag`, para quem mantém o BMO) mostra "subtensão".
- Não cubra as aberturas de ventilação enquanto ele estiver ligado.

## 4. Conversar com o BMO

**Segure o botão vermelho**, fale, e solte. Um aviso vermelho **Ouvindo** aparece na tela
enquanto o microfone está aberto; fora disso o BMO não grava nada (com o "Hey BMO" ligado, ele
só fica atento a esse chamado, dentro dele mesmo: veja abaixo). Para falar sem segurar,
dê **um toque** no vermelho: ele grava até você ficar em silêncio por um instante. O
**verde** cancela a gravação ou interrompe o que ele está dizendo.

Coisas que ele entende (é só falar normalmente):

| Peça                                   | O que acontece                                      |
| -------------------------------------- | --------------------------------------------------- |
| "BMO, toca Os Mutantes"                | toca no Spotify (seção 5)                           |
| "BMO, mostra o clipe de Os Mutantes"   | passa o vídeo do YouTube na tela (seção 5)          |
| "BMO, tira uma foto"                   | faz uma contagem e tira a foto (seção 6)            |
| "BMO, mostra as fotos"                 | abre o álbum                                        |
| "BMO, olha isso" / "o que é isso?"     | olha pela câmera e responde (a foto não é guardada) |
| "BMO, fica feliz"                      | muda a carinha                                      |
| "BMO, vai descansar"                   | descansa                                            |
| "desliga o BMO" / "reinicia o BMO"     | abre a pergunta de energia                          |
| perguntas sobre o tempo, notícias etc. | procura na internet e responde                      |

O BMO guarda o que você pedir para ele lembrar ("BMO, lembra que…") e esquece quando você
pede. As lembranças ficam guardadas dentro dele e vão junto nos backups (seção 8). Para
responder uma conversa, ele manda junto com a pergunta o seu nome e as lembranças ligadas a
ela para o serviço de inteligência artificial que ele usa na internet.

**"Hey BMO":** o BMO também pode acordar ouvindo "Hey BMO", sem botão. Para ligar: ▶ →
**Hey BMO** → **Ligado**; ali mesmo a **Sensibilidade** (Baixa, Média ou Alta) diz o quanto é
fácil acordá-lo (Alta acorda mais fácil, mas também pode acordar sem ninguém chamar). Quando
isso está ligado, aparece uma bolinha verde **Hey BMO** no canto da tela. O som é ouvido só
dentro do BMO até ele acordar.

### Sem internet

O BMO continua funcionando sem internet: o jogo, as fotos e o álbum, os botões, o Wi-Fi e o
descanso. Para conversar, para a música do Spotify e para os vídeos ele precisa de internet;
sem ela, aparece uma nuvenzinha no rosto dele e ele avisa que não consegue pensar nisso agora.

## 5. Música e vídeos

Precisa de uma conta **Spotify Premium** (é regra do Spotify).

**Conectar a sua conta (uma vez):** diga "BMO, conecta o Spotify". Aparece um QR code na
tela. Com o celular **no mesmo Wi-Fi do BMO**, escaneie, entre na sua conta e autorize. A
tela mostra "Spotify conectado! 🎶". Para trocar de conta: "BMO, troca a conta do Spotify".

**Ouvir:** peça por voz ("toca …", "pausa a música", "próxima") ou abra o Spotify no celular
e escolha o aparelho **BMO** na lista de dispositivos.

**Modo música** (cruz para cima no rosto, ou "BMO, modo música"): o BMO dança junto e mostra a
música.

| Botão              | Faz                       |
| ------------------ | ------------------------- |
| Vermelho           | tocar / pausar            |
| ◀ ▶                | música anterior / próxima |
| Cima / baixo       | volume                    |
| Toque no triângulo | falar com o BMO           |
| Verde              | voltar para o rosto       |

Sair do modo música **não** para a música. Quando você fala com o BMO, a música abaixa e
depois volta sozinha.

### Vídeos (YouTube)

"BMO, mostra o clipe de …", "põe um vídeo de …" ou "toca … no YouTube": o vídeo ocupa a tela
no lugar do rosto do BMO. Ele procura alguns vídeos e passa um depois do outro.

**Sem falar:** ◀ no rosto abre o menu **Vídeos** → **Buscar vídeo** → digite no teclado da
tela (a cruz anda, vermelho digita a tecla, toque no triângulo apaga; tocar na tecla também
digita) → **OK**. Aparecem 5 vídeos: a cruz escolhe, vermelho (ou um toque) assiste. O verde
volta: do vídeo para a lista, da lista para o teclado, e do menu para o rosto.

**Sua conta do YouTube:** no menu, **Conectar o YouTube** mostra um QR code e um código. No
celular, abra google.com/device (ou aponte a câmera para o QR code), digite o código e
permita. Pronto: o menu passa a ter **Minhas playlists**, **Vídeos curtidos** e
**Inscrições** (os canais que você segue). É uma vez só; para sair, **Desconectar o
YouTube**. O BMO só vê a conta: não curte, não comenta, não muda nada.

| Botão              | Faz                           |
| ------------------ | ----------------------------- |
| Vermelho           | tocar / pausar                |
| ◀ ▶                | vídeo anterior / próximo      |
| Cima / baixo       | volume do vídeo               |
| Toque no triângulo | falar com o BMO               |
| Verde              | voltar ao menu (o vídeo para) |

- Quando você fala com o BMO, o vídeo pausa e o rosto dele volta; depois o vídeo continua.
  Também dá para pedir "pausa o vídeo", "continua o vídeo", "próximo vídeo" e "fecha o
  vídeo".
- Se o Spotify estiver tocando, ele pausa quando o vídeo começa (e fica pausado).
- Os anúncios são do YouTube; o BMO não mexe neles. Vídeo só com internet.

## 6. Fotos

"BMO, tira uma foto" (ou "tira uma selfie", "tira uma foto nossa"). As fotos ficam guardadas
**só no BMO**, até 200 fotos.

**Álbum** (cruz para baixo no rosto, ou "BMO, mostra as fotos"):

- Cruz para escolher, vermelho abre, toque no triângulo tira uma foto nova, verde sai.
- Com uma foto aberta: ◀ ▶ passam, vermelho abre as opções: **Mandar para o celular**,
  **Mandar todas** ou **Apagar**.
- **Mandar para o celular** mostra um QR code. Escaneie com o celular **no mesmo Wi-Fi** e
  baixe a foto. O link para de funcionar quando você fecha o QR code.

## 7. Wi-Fi

▶ (Configurações) → **Wi-Fi**. Escolha a rede com a cruz, vermelho para **Conectar**, e
digite a senha no teclado da tela:

- a cruz anda pelas teclas, o **vermelho** aperta, o **toque no triângulo** apaga, o **verde**
  cancela;
- **ABC / abc** troca maiúsculas e minúsculas; **?!@** e **#+=** mostram números e símbolos;
- **mostrar** deixa ver a senha; **OK** conecta.

Se a senha estiver errada, o teclado volta vazio para tentar de novo, e o BMO continua na
rede anterior. Na mesma tela dá para **Desconectar**, **Esquecer esta rede** ou entrar numa
**Rede oculta** (pede o nome e depois a senha).

### Novidades do BMO

Com internet, o BMO procura sozinho versões novas dele (ao ligar e a cada 6 horas). Quando
acha uma, ele espera estar livre e abre **Atualizar BMO**, com o que mudou e duas escolhas:

- **Depois** (já vem marcado; o **verde** também é "depois"): nada muda. Ele não pergunta de
  novo por essa versão, mas ela fica em ▶ (Configurações) → **Atualizar BMO**, com "nova!".
- **Atualizar agora**: leva alguns minutos e o BMO reinicia sozinho. Não desligue enquanto
  isso. Depois ele conta se deu certo. Se algo der errado, ele volta para a versão de antes
  sozinho, sem perder nada.

As aventuras, as fotos, as memórias e as contas conectadas não mudam numa atualização.

## 8. Backup: guardar as aventuras

▶ (Configurações) → **Meus dados** → **Criar backup**. Pode salvar no próprio cartão do BMO
ou num **pendrive** colocado numa das portas USB da frente (formatado em FAT32 ou exFAT).

O backup leva: as aventuras do jogo, as fotos, as lembranças do BMO e as preferências dele.
Não leva senhas do Wi-Fi nem as contas do Spotify e do YouTube (depois de restaurar, é só
conectar de novo).

- **Não tire o pendrive** enquanto o BMO estiver copiando.
- O arquivo **não tem senha**: quem tiver o pendrive consegue ver as fotos e as lembranças.
  Guarde-o num lugar seguro.
- **Restaurar backup** traz tudo de volta, por exemplo num cartão novo. Se a energia cair no
  meio, quando o BMO ligar de novo ele termina o que estava fazendo: fica tudo como era antes
  ou tudo como na cópia, nunca uma mistura.
- Se a tela recarregar durante uma cópia ou restauração, o BMO continua trabalhando; é só
  abrir **Meus dados** de novo para ver como terminou. Pedir para desligar no meio também é
  seguro: ele espera terminar.
- **Informações sobre armazenamento** mostra quanto espaço ainda tem.

Vale fazer um backup no pendrive de vez em quando, principalmente depois de avançar no jogo.

## 9. O jogo

Toque no **triângulo** com o rosto do BMO na tela. O jogo salva sozinho e também pela pausa
(segure o triângulo). Para sair, aperte o **verde** com nada aberto: o BMO volta para o rosto
e a aventura continua de onde parou na próxima vez.

Dentro do jogo, os botões são do jogo: para falar com o BMO, saia primeiro.

## 10. Quando algo dá errado

| O que acontece                        | O que fazer                                                                 |
| ------------------------------------- | --------------------------------------------------------------------------- |
| Tela escura, mas a luz da placa acesa | ele está descansando: aperte qualquer botão                                 |
| Ele não entende o que eu falo         | segure o vermelho até terminar de falar; fale mais perto do BMO             |
| Nuvenzinha no rosto                   | sem internet: confira ▶ → Wi-Fi                                             |
| A música não toca                     | confira o Wi-Fi; diga "BMO, conecta o Spotify" se pedir para conectar       |
| O vídeo não passa                     | confira o Wi-Fi; alguns clipes só passam no YouTube: o BMO pula para outro  |
| O QR code não abre no celular         | o celular precisa estar no **mesmo Wi-Fi** que o BMO                        |
| Minhas playlists sumiram do menu      | ◀ → **Conectar o YouTube** de novo (a conta foi desconectada)               |
| Tudo travado, nenhum botão responde   | espere um minuto (ele se recupera sozinho); se não, ▶ → Energia → Reiniciar |
| Nem as Configurações abrem            | tire e recoloque a energia: os saves ficam protegidos                       |
| Algo estranho que se repete           | anote o que aconteceu e chame a Bárbara                                     |
