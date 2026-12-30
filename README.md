# Última Zona — servidor online (até 4 jogadores)

Arquivos (todos na raiz do repositório): `server.js`, `package.json`, `render.yaml`, `index.html`.

## Hospedar grátis no Render
1. Extraia o ZIP. No github.com crie um repositório e use **Add file → Upload files** para enviar os arquivos.
2. No render.com entre com o GitHub → **New → Web Service** → escolha o repositório.
3. Build Command: `npm install` | Start Command: `npm start` | Instance Type: **Free**.
4. Abra o endereço gerado (`https://SEU-NOME.onrender.com`).

## Jogar
1. Todos abrem esse endereço no Chrome e criam conta.
2. Um toca em **JOGAR ONLINE → CRIAR SALA** e envia o código.
3. Os outros digitam o código e tocam em **ENTRAR**. O dono toca em **INICIAR PARTIDA**.

## Limites do plano gratuito
- O servidor dorme após 15 minutos sem tráfego; o primeiro acesso depois leva cerca de 1 minuto.
- Se o servidor reiniciar, as salas abertas são perdidas (ficam na memória).
- Há limite mensal de horas e de tráfego.

## Testar no PC
`npm install && npm start`, depois abra `http://localhost:3000`.

## Quando atualizar o jogo
Envie o novo `index.html` e `server.js` juntos.
