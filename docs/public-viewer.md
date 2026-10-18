# Visualização pública

- Visitantes sem sessão que abrem `/` são encaminhados para `/visualizacao`. A página mostra a fila
  de veículos em modo somente leitura, sem exigir login.
- O RPC `list_public_vehicles` retorna apenas identificador, placa, status e horários de veículos em
  operação ou concluídos nas últimas 24 horas. Notas, funcionários, mensagens, fotos, relatórios e
  configurações não são disponibilizados nessa rota.
- O papel `anon` não tem leitura direta das tabelas do domínio nem permissão para executar RPCs de
  alteração. O acesso público é limitado à função de leitura; relatórios, exportações, detalhes
  internos e configurações continuam protegidos por autenticação.
