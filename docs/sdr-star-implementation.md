# SDR Star — implementação incremental

## Fase 1 — Fundação e importação (branch feat/star-sdr-foundation)
- Seletor CRM / Financeiro / SDR; acesso DEV e CEO, com bloqueador global preservado.
- Workspace por unidade ativa, sem acesso cruzado entre unidades.
- Listas SDR em rascunho, vinculadas a turma/curso existentes; importação CSV/TXT (até 2.000 linhas, 2 MB).
- Normalização estrita de telefone brasileiro, deduplicação por lista, identificação de cadastros CRM ambíguos, matriculados e vinculados a responsáveis.
- Importação idempotente por unidade e solicitação; não cria/edita lead CRM nem dispara mensagens.
- Pipeline inicial de contagens por estado e consulta paginada de contatos; não é ainda Kanban operacional.
- Conhecimento textual em rascunho, categorias e escopo por unidade/curso/turma.
- Sem integração de modelos, publicação de conhecimento, canal SDR ou workers de envio nesta fase.

## Fase 2 — Operação e conhecimento
- Modelo de campanha separado da lista, elegibilidade com evidência de permissão, supressão persistente, revalidação de turma/lead e exclusividade por contato.
- Editar/publicar versões de agente e de conhecimento, retrieval com escopo obrigatório; portar os contratos da Growup, não suas credenciais nem o banco de clientes.
- Testar decisões de qualificação, recusa, transferência humana, preço e turma consultados no CRM; memória individual e trilha de auditoria.

## Fase 3 — Atendimento e follow-up
- Canal dedicado, integração oficial WhatsApp, templates e janela de atendimento; sem envio por padrão.
- Inbox e worker isolados do servidor web. Adaptar Growup: lib/followup/engine.ts, enroll.ts, aplicar-inbound.ts, silence-sweep.ts e lib/agent-engine/agent/followup-turn.ts, schedule-followup.ts, search-knowledge.ts, lead-notes.ts.
- Fila persistente com claim/lease, idempotência e reconciliação de resultado incerto. Consultar bloqueador global e pausa individual antes de cada ação. Sem autorização ou com opt-out, não enviar.
- Handoff atômico ao CRM, preservando responsável/turma e histórico; evitar envio concorrente por humano e IA.

## Fase 4 — Validação e implantação
- Testes isolados, sem contato externo; verificar segregação de unidades, reimportação, recuperação após restart e corrida entre inbound/worker.
- Homologação visual/autenticada, piloto autorizado e monitorado, dashboard de resultados reais e custos.
- Publicação separada, somente Star, com rollback. Não alterar Mafra ou Growup.

### Entrega incremental de inteligência
- Agente por unidade: rascunhos imutáveis, uma versão publicada por vez, versões anteriores preservadas.
- Material textual publicado/arquivado e busca lexical PostgreSQL em escopo de unidade, curso e turma. Não há embeddings ou RAG vetorial ainda.
- Laboratório fictício isolado do CRM e dos contatos reais: sessão vinculada ao autor e à versão de agente, memória/resumo e histórico persistentes, referências de fontes, idempotência e reserva de turno concorrente.
- Modelo configurável pelo servidor (STAR_SDR_MODEL, padrão gpt-4.1-mini); chamadas com store:false; recusas e solicitação humana tratadas deterministicamente. Decisões de follow-up/transferência são propostas, não ações.
- Adaptados os conceitos de preview sem efeitos, versionamento e recuperação de conhecimento da Growup, sem transplantar seu runtime Supabase. Ainda faltam memória operacional por contato real, RAG vetorial, canal oficial e worker.

### Entrega incremental de operações
- Campanha por lista/turma e versão publicada do agente, planejamento ativo/pausa/encerramento.
- Revisão individual com referência de permissão informada pelo operador (não valida a autenticidade da evidência). Exclusividade de telefone por unidade entre campanhas não encerradas, supressão persistente na unidade, revalidação do CRM e turma antes da preparação.
- Fila PostgreSQL de ativação e follow-up: tarefas agendadas, em revisão, registradas ou canceladas. Processamento manual de até 25 tarefas vencidas em transação atômica, sem chamada externa; idempotência nos registros de interação.
- Memória operacional: histórico de anotações e interações registradas pelo operador, resumo e situação do contato. Retornos limitados pela versão do agente e pela data da turma.
- Bloqueador geral suspende preparação de tarefas e registro de atendimentos, inclusive para a conta proprietária. Encerramento e supressão cancelam pendências. Sem envio de mensagens, transferência real ao CRM, agendador autônomo ou conexão WhatsApp nesta entrega.

### Atendimento assistido integrado à fila
- Tela Atendimento SDR lista as tarefas em revisão de campanhas em planejamento, com dados da turma e resumo operacional.
- Geração manual de proposta com agente versionado e conhecimento publicado da unidade/curso/turma. Contexto opcional, histórico e resumo com minimização de identificadores por correspondência textual; revisão humana obrigatória, sem garantia de anonimização completa.
- Reserva persistente, idempotência, revalidação de elegibilidade/bloqueios/limites antes e após a geração e detecção de alteração na memória durante o processamento.
- Proposta de resposta, intenção e próximo passo ficam separados de interação efetivamente ocorrida. Não envia, não agenda automaticamente, não altera o CRM. Sem chave configurada, falha explicitamente nas conversas livres; regras determinísticas independem do modelo.
- Próxima integração: canal oficial de atendimento, webhooks e processamento autônomo controlado.

### Conexão exclusiva WhatsApp SDR
- Menu Conexões por unidade e permissões DEV, CEO, DIRETOR, MARKETING e GERENTE.
- Instância Evolution exclusiva, nome interno vinculado ao UUID da unidade, armazenamento próprio, sem alterar o CRM/Financeiro.
- QR Code autenticado, status, número quando informado e desconexão; sem credenciais expostas.
- Respeita bloqueio global/unidade nas ações externas, serializa operações e não cria webhook nem envia mensagens. Pareamento real exige número dedicado e leitura do QR por operador autorizado.

### Recebimento SDR (webhook isolado)
- Configuração automática na conexão, com reconciliação das sessões existentes pelo cron, token aleatório exclusivo da sessão, autenticação, limite do corpo, somente eventos de texto de JID telefônico verificável.
- Vincula exclusivamente aos membros aprovados da unidade; não importa leads desconhecidos, ignora mensagens próprias, grupos e LIDs não resolvidos.
- Deduplicação transacional por sessão/telefone/ID, memória operacional, invalidacão de propostas antigas, cancelamento de tarefas de silêncio e nova revisão inbound; pausas e bloqueios mantêm a fila sem despacho.
- Opt-out determinístico bloqueia novas abordagens mesmo durante pausas; nenhum envio ou chamada automática ao modelo neste estágio.

- Endpoint POST /api/cron/sdr-review protegido pelo CRON_SECRET prepara tarefas vencidas de campanhas em planejamento, com lotes limitados e revalidação de bloqueio/eligibilidade. Não chama a IA nem envia mensagens.

- A interface não possui ação de ativação de recebimento: o servidor configura o webhook e repete falhas pelo cron, preservando o isolamento por unidade.

### Motor autônomo (Growup adaptada à Star)
- Referências revisadas: Growup lib/followup/engine.ts (claim e idempotência), aplicar-inbound.ts (resposta cancela silêncio), agent/followup-turn.ts e schedule-followup.ts (guardrails e retornos).
- Campanhas já existentes permanecem em preparação até iniciar a campanha; o comando normal de iniciar ativa o motor, sem aprovação por mensagem. Só processa contatos cuja permissão foi registrada, unidades liberadas e sessão conectada.
- Reserva persistente antes de chamar a Evolution, revalidação de membro/conhecimento/pausa/bloqueios e horário, sem reenvio automático diante de confirmação incerta.
- Memória registra o resultado real confirmado pelo provedor; retornos limitados ao agente e à data da turma. Encerramento não envia mais mensagens. Handoff tenta CRM compatível ou marca qualificado para intervenção; não sobrescreve consultor ou turma.
- Pausa e retomada individual disponíveis na carteira. A rotina cron existente executa uma tarefa por rodada (até uma a cada dois minutos). Horário padrão 08h–19h de segunda a sábado em Brasília.

- Homologação isolada: 272 testes automatizados aprovados, um ignorado; teste de integração PostgreSQL local com provedores simulados em tests/integration/sdr-engine-isolated.sh (envio, fila, duplicidade, pausa, bloqueio, CRM e resultado incerto).

### Central de atendimento e indicadores
- Conversas por membro da campanha, com busca, filtro, histórico paginado (mensagens recebidas, envios confirmados, notas humanas, transferências e envios incertos diferenciados), memória, turma, preço atual e próxima tarefa.
- Ações de assumir/pausar, retomar e anotar aproveitam o controle operacional existente. O envio humano pelo próprio chat ainda não está disponível; a aba de revisão assistida permanece acessível.
- Kanban refletindo o estado real dos contatos vinculados a campanhas; sem movimentação manual que ignore elegibilidade.
- Indicadores acumulados por telefone único e por unidade: importação, envio confirmado, resposta, qualificação, transferência registrada e matrícula vinculada ao CRM. As etapas não são necessariamente subconjuntos umas das outras.
- APIs autenticadas de leitura mantêm os limites de unidade e a revisão assistida original. Integração isolada verifica conversa, Kanban, métricas, 401 sem sessão e 404 para membro inexistente.

### Envio humano no chat SDR
- O operador autorizado pode enviar texto ao contato elegível pelo WhatsApp exclusivo da unidade. A reserva durável pausa a IA individualmente antes do envio e utiliza a mesma trava transacional do motor autônomo.
- Mensagens humanas confirmadas aparecem separadas das mensagens da IA; o histórico da IA inclui o texto humano. Tarefas anteriores são canceladas após confirmação; novos recebimentos permanecem disponíveis para retomada.
- Resultado incerto não é reenviado automaticamente: o operador deve verificar no WhatsApp e registrar se foi enviado ou não. O registro manual de conferência é identificado separadamente de uma confirmação do provedor.
- Contatos suprimidos, transferidos, encerrados, unidades bloqueadas e turmas indisponíveis não recebem mensagens pelo chat. A retomada da IA fica bloqueada enquanto houver envio pendente de confirmação.
- Teste de integração isolado ampliado: envio humano, idempotência, pausa, cancelamento de tarefa, histórico, proteção de sessão/origem, bloqueio de reenvio e resolução manual.

### Preparação em lote
- A ação Preparar contatos em lote abrange todos os contatos em revisão da lista (até 2.000), não apenas a página atual. Requer referência da permissão comprovada para o conjunto e confirmação única do operador; permissões distintas devem ser tratadas em listas separadas ou individualmente.
- Revalida telefones, supressões, matrículas, responsáveis comerciais, ambiguidade no CRM e vínculo com outra campanha. Aprovados recebem membro e tarefa de ativação na mesma transação; motivos dos demais são apresentados, sem inclusão automática.
- Campanha ativa precisa ser pausada antes de preparar novos contatos. A preparação não ativa campanha nem envia mensagens. A operação tem registro de auditoria e idempotência por solicitação e unidade.
- Teste isolado: 600 contatos fictícios, 595 preparados, 5 impedidos (supressão, matrícula, responsável, ambiguidade, outra campanha), repetição sem duplicação de membros/tarefas e ausência de disparos na campanha em preparação.

### Capacidade e isolamento da operação
- Dois workers por ciclo, cada um atendendo uma unidade; até duas tarefas por unidade a cada ciclo de dois minutos, limitado pelo orçamento de tempo. Prioridade: mensagens recebidas, follow-ups, ativações.
- Limite inicial de 30 tentativas de envio automático por unidade em janela móvel de uma hora (reservas e envios incertos também contabilizados). Não representa garantia de entrega nem limite oficial do WhatsApp. Configuração server-side: STAR_SDR_TASKS_PER_UNIT (1–3, padrão 2), STAR_SDR_UNIT_WORKERS (1–3, padrão 2), STAR_SDR_HOURLY_ATTEMPTS (1–60, padrão 30). Não aumentar sem piloto e verificação das condições do canal.
- Lease por unidade, revalidado na transação de despacho; checagem de conexão antes da inferência; unidade desconectada não impede as demais.
- Falha sem envio: intervalos crescentes, revisão humana após três falhas. Envio incerto nunca é repetido automaticamente. Painel apresenta tentativas por hora, fila de respostas, revisões, tentativas futuras e última verificação do canal.
- Testes isolados de duas unidades: quatro tarefas por ciclo, prioridade inbound, quotas independentes (limite de teste reduzido a seis), lease, desconexão de uma unidade e três falhas simuladas do modelo sem bloquear outros contatos. Teste não utiliza WhatsApp real.

### Central de controle da operação
- Menu Controle da operação (/sdr-controle): configurações independentes por unidade, pausa e retomada do motor autônomo, dias e janela em horário de Brasília, limite de tentativas/hora, tarefas/ciclo e intervalo padrão do primeiro follow-up.
- DEV, CEO, DIRETOR e GERENTE podem alterar; MARKETING pode consultar. Sessão, unidade autorizada e origem de mutação validadas. Histórico registra versão, operador, horário e configuração. Revisões concorrentes são recusadas.
- Padrões preservados: habilitado, segunda a sábado 08h–19h, 30 tentativas/hora e duas tarefas/ciclo (ou limites existentes do ambiente), primeiro retorno em 24h. A UI não pode superar os tetos do servidor. Pausa não ativa campanhas previamente inativas, não altera CRM/Financeiro nem suspende recebimento ou chat humano.
- Motor consulta política ao escolher unidade/tarefa e antes da reserva e despacho. Alterações não interrompem uma requisição de envio já em curso. Configuração corrompida falha fechada. Retornos explícitos mantêm a decisão validada; intervalo padrão aplica-se a novos retornos após ativação, sem alterar tarefas já agendadas.
- Teste isolado autenticado comprovou pausa independente, horário fora da janela, quota de 1/h e ciclo de 1, primeiro retorno de 48h, histórico/revisão e rejeição de teto excedido, sessão ausente e origem inválida. Nenhuma mensagem real enviada.

### Latência Evolution (14/12/2026)
- Medições reais da VPS Star: consulta geral fetchInstances retornou 94 instâncias em 22,08s (124818 bytes), enquanto consultas específicas de sessão inexistente retornaram 404 esperado em 111–426ms. A consulta geral é diagnóstico, não caminho de envio do SDR; não há sessão SDR real para aferir latência de envio/recebimento.
- Reduzidas chamadas redundantes de estado em reserva de envio e configuração de webhook; validação fresca obrigatória imediatamente antes de enviar. Tela usa cache de leitura por sessão de 3s para estado e 60s para número, com deduplicação de concorrência, invalidação em mudanças e timeout de 2,5s para metadados. Estado do provedor limitado a 5s por padrão. Polling não se sobrepõe nem executa durante ação do operador.
- A instância Evolution está em host externo ao servidor Star. Não houve alteração ou reinício do provedor compartilhado. O gargalo da listagem geral permanece externo; é necessário acesso administrativo à infraestrutura Evolution para otimizar essa rota.
- 282 testes aprovados, build e integração isolada aprovados. Sem envio real.

### Continuidade após atendimento humano
- Retomar IA reavalia elegibilidade, turma, supressões e envios incertos sob o lock transacional da unidade. Preserva tarefa aberta, não duplica por cliques repetidos e não envia mensagem diretamente.
- Sem tarefa aberta, resposta recebida depois da última ação efetiva tem prioridade. Após envio humano confirmado, agenda retorno a partir do último envio conforme intervalo padrão da unidade, limitado à data da turma e ao máximo de follow-ups. Reaproveita tarefa de follow-up cancelada por envio humano somente se não houver registro de despacho. Se não houver retorno permitido, fica aguardando nova resposta. Não reativa campanha pausada ou fechada.
- IA utiliza histórico humano para continuar o atendimento sem repetir apresentação; interface informa se a fila foi recuperada, prazo e impedimentos.
- Testes isolados: retomada com prazo 48h, idempotência, envio incerto bloqueado, tarefa original preservada após verificação de não envio, reaproveitamento, inbound prioritário, limite de follow-ups e data da turma. Nenhum disparo real.

### Transferência comercial com confirmação
- O encaminhamento ao CRM é confirmado em transação antes de tentar mensagem ao interessado. O lead novo entra na fila compartilhada em Qualificado; registro compatível já existente é reaproveitado, notas anteriores são preservadas e etapas iniciais avançam a Qualificado. Etapas posteriores não retrocedem. Conflitos de vínculo exigem revisão humana.
- Observações incluem curso, turma, preço cadastrado, resumo, última solicitação (com redação operacional de dados) e próximo passo. Inbox SDR fornece link ao lead no CRM.
- Uma confirmação padronizada informa o encaminhamento efetivo, sem prometer prazo, matrícula ou condição. Reserva durável separada do estado de transferência, contabilizada no limite horário e revalidada sob lock de unidade antes do envio, incluindo supressões, campanha, canal, novas mensagens e fila do CRM.
- Aceite do provedor aparece como mensagem de saída; ausência de envio ou confirmação incerta aparece como evento e status de atendimento. Falha nunca desfaz encaminhamento; não há reenvio automático tardio, cabendo ao consultor verificar/confirmar. Registros antigos não são reenviados.
- Testes isolados: confirmação aceita, limite esgotado mantendo transferência, provedor incerto sem reenvio, reaproveitamento de CRM preservando observações, histórico e ausência de novas tarefas. 282 testes unitários aprovados, 1 omitido, compilação e integração aprovadas. Sem envios reais.

### Atendimento multimídia recebido
- Webhook SDR reconhece áudio, imagem, PDF (incluindo documento com legenda), vídeo e figurinha, preservando somente referência à sessão/mensagem, tipo, tamanho declarado e texto/legenda. Não persiste base64, URL externa ou chaves de mídia. Mantém deduplicação, autenticação, vínculo por unidade e opt-out.
- Antes da resposta comercial, o worker recupera o arquivo pela rota dedicada Evolution getBase64FromMediaMessage, com a sessão SDR autorizada e a chave original da mensagem. Limite de 5 MiB, validação de MIME/assinatura binária e leitura limitada; sem buscar URLs fornecidas pelo lead. Processa um arquivo por tarefa por vez, fora do lock transacional, revalidando contexto e lease antes de gravar.
- Áudio: transcrição pelo endpoint de áudio da OpenAI (STAR_SDR_TRANSCRIBE_MODEL, padrão gpt-4o-mini-transcribe). Imagem JPEG/PNG/WebP e PDF: Responses API com store=false (STAR_SDR_MEDIA_MODEL, padrão gpt-4.1-mini). Extração apenas do conteúdo relevante à conversa comercial, com redação operacional e orientação para revisão de documentos pessoais/ilegíveis; conteúdo multimídia não é fonte de conhecimento comercial. Modelo de transcrição padrão deve ser reavaliado antes de 26/02/2027, data de descontinuação anunciada.
- O texto interpretado integra a memória e o atendimento. Arquivos inválidos, não suportados, grandes, falhas de recuperação/IA ou análise inconclusiva pausam o contato; nenhuma resposta automática enquanto há mídia pendente. Operador deve conferir o original no WhatsApp antes de responder; envio manual confirmado marca os arquivos anteriores como revisados. Não oferece reprodução ou download do original no SDR. Não envia áudio ou arquivos ao lead.
- 285 testes automatizados aprovados, um omitido; build e integração isolada aprovados. Webhook deduplicado, interpretação simulada de áudio, imagem e PDF e arquivo inválido com pausa sem envio. Validação com serviços multimídia reais não concluída (execução adicional bloqueada pela ferramenta); homologação com sessão real ainda necessária. Nenhuma mensagem real enviada.

### Recuperação individual de tarefas
- Campanhas e Revisão de tarefas oferecem Recuperar tarefa para falhas anteriores ao envio que atingiram o limite de tentativas. A ação revalida unidade, campanha, contato, turma, supressão, pausa humana, ausência de mídia pendente, ausência de reserva/envio e processamento em curso. Reinicia o contador de tentativas e mantém histórico de propostas; máximo de duas recuperações manuais por hora por tarefa. Não dispara mensagem diretamente.
- Conferência de envio incerto da IA na conversa: operador verifica o WhatsApp e declara enviado ou não enviado. Reserva incerta não é repetida automaticamente; encerra ou cancela a tarefa original, mantém o contato pausado para decisão humana e registra o resultado. Envios confirmados manualmente aparecem identificados no histórico. Registro manual de atendimento não pode resolver implicitamente envios incertos.
- Registro de auditoria por unidade, tarefa, membro, operador, solicitação e estado anterior. Repetição da mesma solicitação é idempotente. Arquivos ilegíveis continuam exigindo revisão humana; confirmação de encaminhamento comercial incerta continua sob responsabilidade do consultor.
- 285 testes aprovados, um omitido; build e integração isolada aprovados. Cenários adicionais: recuperação após três falhas do modelo, nova execução única, histórico, recusa de reprocessamento de envio incerto, conferência explícita de não envio e ausência de repetição. Sem mensagens reais ou alterações de campanhas de produção. Confirmação de envio por operador implementada, ainda sem cenário de integração específico.

### Correção da importação CRM e início de campanha vazia (15/12/2026)
- BH: lista original 626 linhas, 539 inválidas na importação, 87 persistidas (59 com responsável comercial, uma ambígua e 27 em revisão). WhatsApp conectado; campanha iniciada sem membros nem tarefas. A exportação CSV do próprio CRM escapa telefones iniciados por + com apóstrofo, que o importador rejeitava. Corrigida a normalização desse formato, sem alterar a proteção de fórmulas na exportação nem inferir dígitos.
- Campanhas sem contatos preparados não podem ser iniciadas. Interface mostra motivo e alerta quando a importação descarta linhas. Campanha vazia existente em BH pausada sob lock da unidade; nenhuma mensagem enviada ou responsável alterado. O CSV original deve ser reimportado, pois as linhas rejeitadas não foram persistidas. O número recuperável depende do conteúdo efetivo do arquivo original.
- 293 testes aprovados, um omitido; build e integração isolada aprovados, inclusive rejeição do início vazio.

### Estilo conversacional BH
- Opt-in de estilo por instrução da versão publicada do agente, sem alterar a linguagem de Tramandaí. Identificação breve da escola, uma pergunta-chave por turno, sem apresentação burocrática, nome humano fictício ou simulação de contato anterior. Transparência quando perguntado sobre automação. Respostas de preço/localização usam fatos atuais e linguagem direta. Aceite de contato com consultor encaminha com preferência de horário, não agenda confirmada.
- 294 testes aprovados, um omitido; build e integração isolada aprovados. Seis cenários adicionais com modelo real e mensagens fictícias aprovados, incluindo pergunta sobre identidade automatizada. Nenhum disparo.

### Preparação de carteira com limite por lote
A operação de preparação recebe limite opcional de contatos, valida permissões e elegibilidade no servidor, mantém excedentes em revisão e registra o limite na auditoria. O painel inicia com quantidade sugerida de cinco; alterar o limite exige nova confirmação. A preparação continua separada da ativação e não inicia disparos. Teste isolado: cinco preparados entre 600 registros fictícios, 590 elegíveis aguardando o próximo lote, cinco bloqueios preservados, repetição idempotente e rejeição de reutilização da solicitação com limite diferente. 294 testes aprovados, um omitido; build e integração isolada aprovados.
