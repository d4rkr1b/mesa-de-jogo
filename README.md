# Mesa de Jogo

App para o iPad (e web) com estatísticas de jogo de basket: registo de jogo ao vivo, mapa de lançamentos, ficha de jogo, quintetos, relatório em PDF, análise de equipa e fichas das atletas, divididas por equipas (Sub18, Sub22, Seniores).

No registo ao vivo, o botão **RO** da linha Adversário guarda os ressaltos ofensivos da equipa adversária. Os **pontos de 2.ª oportunidade** são calculados sozinhos: são os que entram na mesma posse depois de um ressalto ofensivo (cesto de 2 ou 3, ou lances livres), para nós e para o adversário. Os jogos registados antes deste botão não têm os ressaltos ofensivos do adversário e ficam de fora dessas contas.

Os jogos sem vídeo podem ser guardados **só com o boletim** (lançamentos de 2 e triplos marcados, lances livres, faltas e +/− de cada atleta). Contam para os pontos, lances livres, faltas e +/−; as percentagens de lançamento, ressaltos, assistências, perdas e quintetos usam só os jogos com registo ao vivo.

A aba **Análise** junta os jogos terminados de uma equipa. Em **Equipa** mostra:

- uma leitura automática;
- resultados e pontos por 100 posses;
- os quatro fatores, nas vitórias e nas derrotas;
- a média de cada período;
- o mapa de lançamentos da época;
- os quintetos da época;
- a evolução jogo a jogo.

Em **Jogadoras** compara as atletas dessa equipa: pontos, eFG%, TS%, ressaltos, assistências, perdas, +/−, uso e o saldo da equipa com e sem cada uma em campo. Toca numa atleta para ver a análise dela nessa equipa. As posses do adversário não são registadas e contam-se iguais às nossas.

**Relatórios individuais** (PDF só com as estatísticas de uma atleta):

- de um jogo: na **Ficha de jogo**, botão **Relatório individual**, e toca na atleta;
- da época: na ficha da atleta (**Atletas**) ou na **Análise → Jogadoras**, toca em **Relatório PDF**. Junta os jogos terminados de todas as equipas em que a atleta jogou (Sub18, Sub22, Seniores), com uma tabela por equipa e a equipa de cada jogo.

As folhas saem sempre cheias: o relatório é medido em três tamanhos de letra e fica o que precisa de menos folhas. Quando sobra espaço, entram blocos extra:
- o gráfico de pontos por jogo;
- os máximos da época;
- casa e fora, vitórias e derrotas;
- a comparação do jogo com a época.

O mapa de lançamentos e o gráfico crescem até ao fundo da folha.

Nos quintetos (separador, relatório de jogo e Análise) aparecem todos os quintetos que jogaram, com uma linha de total: os marcados e sofridos somam o resultado.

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
- `src/analysis.js`: cálculos da aba Análise (quatro fatores, períodos, quintetos da época, uso e saldo com e sem cada atleta)
- `src/court.js`: geometria do campo FIBA
- `src/report.js`: relatórios em PDF (de jogo e individuais)
- `src/pdf.js`: carrega o gerador de PDF antes do toque, para a partilha no iPad
- `src/sample.js`: dados de exemplo
- `src/views/`: `games` (época e jogos), `live` (registo), `reports` (ficha, lançamentos, quintetos), `analysis` (análise de equipa e das jogadoras), `athletes` (plantel por equipas, fichas, cópias)
- `prototipo.html`: o protótipo original, para referência
