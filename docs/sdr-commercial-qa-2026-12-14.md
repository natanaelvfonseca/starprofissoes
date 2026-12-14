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

## Aperfeiçoamento de contexto e qualidade comercial
- Respostas diretas e determinísticas para perguntas isoladas de preço, data, cidade, desconto/parcelamento sem condições confirmadas, matrícula afirmativa e retorno explícito. Questões compostas continuam com o modelo. Valores vêm do CRM; valor em BRL divergente explicitamente citado é substituído por resposta conservadora, sem promessa de condição comercial.
- Histórico passa a identificar falas de lead, IA com envio confirmado, humano e anotações, consultando os registros de envio reais e as mensagens recebidas. Até 16 registros recentes, com redação operacional; sinalizador de saída anterior evita reapresentação repetida. Respostas a dúvidas comuns não agendam retornos sem indicação temporal; pedido explícito continua submetido a limite e data da turma.
- Comparação qualitativa com respostas anteriores: preço correto, não repetir apresentação em conversas com histórico, responder diretamente ao desconto e não solicitar nome para retorno. Rodada 1: 27/30 decisões e 8/10 critérios adicionais. Rodada 2: 30/30 e 9/10. Rodada final: 30/30 e 10/10. Dados de turmas reais e mensagens sintéticas, modelo real gpt-4.1-mini, sem envio WhatsApp ou mudança de campanhas. Os critérios são verificações delimitadas, não medida de conversão ou garantia de acerto em conversas reais.
- 292 testes automatizados aprovados, um omitido, zero falhas; build e integração isolada aprovados. Materiais específicos dos cursos continuam dependendo de conteúdo comercial verificado da escola. Nenhum desconto, certificado, carga horária ou condição inexistente foi cadastrado.
