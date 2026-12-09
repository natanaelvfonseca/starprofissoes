# Financeiro Star
Base: branch easypanel-production (1113fbf). Componentes adaptados do CRM Mafra (a1e02a0).
- Área financeira separada do comercial; DEV/CEO somente, preservando política existente.
- WhatsApp WAHA: STAR_FINANCIAL_WAHA_BASE_URL e STAR_FINANCIAL_WAHA_API_KEY; sessão exclusiva star_<unidade>_<aleatório>; webhook https://crm.starprofissoes.com.br/api/webhooks/star-inbox.
- Google Sheets: STAR_FINANCIAL_GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON_BASE64 ou STAR_FINANCIAL_GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON. Compartilhar planilha com conta de serviço exclusiva da Star.
- CAEZ: mantém a integração e dados existentes por unidade.
- A carteira Sheets é separada dos registros CAEZ (sem soma duplicada). Não há importação automática de CAEZ para carteira Sheets.
- Não foram copiados bootstrap, cron de cobrança, cron de respostas nem credenciais da Mafra. Nenhuma cobrança automática é ativada.
