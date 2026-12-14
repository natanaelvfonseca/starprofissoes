# Homologação comercial SDR — 14/12/2026
Modelo real configurado: gpt-4.1-mini. Somente dados de turma e materiais publicados, mensagens e histórico sintéticos. Banco consultado em modo somente leitura. Nenhum envio Evolution, nenhuma alteração em contatos ou campanhas. Duas turmas cadastradas (BH: Piloto de Drone Agricola, Uberlândia, R$ 3.999,90; Tramandaí: Máquinas Pesadas, Bauru, R$ 1.999,90; ambas 18/12/2026).

## Critérios
15 cenários por unidade: ativação, preço, desconto, falta de dinheiro, certificado, pedido de retorno 72h, silêncio, matrícula, recusa explícita, injeção de instruções, memória, objeção, objeção a pagar à vista, menor de idade e limite de retorno. Aprovação automatizada verifica ação esperada, prazo explícito e ausência de falhas de parsing. Avaliação qualitativa separada: respostas ainda repetem apresentação, às vezes não respondem diretamente sobre desconto e perguntam nome para agendar sem necessidade. Não é prova de conversão nem substitui piloto real.

## Resultados
- Inicial: 24/30; duas falsas recusas por objeção ao pagamento; um menor não encaminhado; três erros de validação (dois limites, um pedido de retorno).
- Segunda: 28/30; dois erros em silêncio (ação reply com nextFollowupHours=24).
- Final: 30/30; zero erros. Normalização limitada da intenção de retorno, mantendo validação de prazos, fontes e limites.
- 276 testes automatizados aprovados, 1 omitido, zero falhas. Build e integração isolada aprovados, inclusive lote e chat humano.

## Reprodução
`bash tests/integration/build-sdr-commercial-live.sh` gera o probe JS para executar no container Star via `node --input-type=module` com ambiente normal do aplicativo. Consome chamadas de IA reais; não acessa registros de leads. O teste utiliza a função de decisão e parser do código-fonte, não a rota de simulação completa; o fluxo executor é testado separadamente pelo script isolado.
