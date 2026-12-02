# Mesa de Jogo

App para o iPad (e web) com estatísticas de jogo de basket: registo de jogo ao vivo, mapa de lançamentos, ficha de jogo, quintetos, relatório em PDF e fichas das atletas, divididas por equipas (Sub18, Sub22, Seniores).

No registo ao vivo, o botão **RO** da linha Adversário guarda os ressaltos ofensivos da equipa adversária. Os **pontos de 2.ª oportunidade** são calculados sozinhos: são os que entram na mesma posse depois de um ressalto ofensivo (cesto de 2 ou 3, ou lances livres), para nós e para o adversário. Os jogos registados antes deste botão não têm os ressaltos ofensivos do adversário e ficam de fora dessas contas.

Os jogos sem vídeo podem ser guardados **só com o boletim** (lançamentos de 2 e triplos marcados, lances livres, faltas e +/− de cada atleta). Contam para os pontos, lances livres, faltas e +/−; as percentagens de lançamento, ressaltos, assistências, perdas e quintetos usam só os jogos com registo ao vivo.

Funciona sem internet e instala-se no ecrã principal do iPad. Os dados ficam guardados no dispositivo (IndexedDB). A página **Atletas → Cópia de segurança** exporta e importa tudo num ficheiro `.json`.

## Correr no PC

```bash
npm install
npm run dev
```

Abre http://localhost:5173.

## Publicar

Cada `git push` para o ramo `main` publica a app no GitHub Pages (`.github/workflows/deploy.yml`). No repositório, em **Settings → Pages**, a fonte tem de ser **GitHub Actions**.

## Estrutura

- `src/main.js`: arranque, cabeçalho, separadores e relógio
- `src/state.js`: dados, equipas e gravação no dispositivo
- `src/stats.js`: cálculo das estatísticas (eFG%, TS%, posses, quintetos, leitura automática)
- `src/court.js`: geometria do campo FIBA
- `src/report.js`: relatório de jogo em PDF
- `src/sample.js`: dados de exemplo
- `src/views/`: `games` (época e jogos), `live` (registo), `reports` (ficha, lançamentos, quintetos), `athletes` (plantel por equipas, fichas, cópias)
- `prototipo.html`: o protótipo original, para referência
