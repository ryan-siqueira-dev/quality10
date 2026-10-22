# Visualização pública

- Visitantes sem sessão que abrem `/` são encaminhados para `/visualizacao`. A página mostra a fila
  de veículos em modo somente leitura, sem exigir login.
- O RPC `list_public_vehicles` retorna apenas identificador, placa, status, foto e horários de veículos em
  operação ou concluídos nas últimas 24 horas. Notas, funcionários, mensagens, relatórios e
  configurações não são disponibilizados nessa rota.
- A miniatura da foto aparece ao lado da placa, no mesmo formato do painel da equipe, para o cliente
  reconhecer o carro com mais rapidez. Veículos sem foto exibem um marcador no lugar da imagem.
- O bucket `vehicle-photos` continua privado. A política `vehicle photos public read` concede leitura
  anônima apenas às fotos dos veículos atualmente exibidos nessa tela, por URLs assinadas temporárias;
  a função `is_public_vehicle_photo` mantém a mesma janela de visibilidade do RPC.
- O papel `anon` não tem leitura direta das tabelas do domínio nem permissão para executar RPCs de
  alteração. O acesso público é limitado à função de leitura; relatórios, exportações, detalhes
  internos e configurações continuam protegidos por autenticação.
