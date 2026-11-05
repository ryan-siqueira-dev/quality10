# Visualização pública

Visitantes sem sessão que abrem `/` são encaminhados para `/visualizacao`, uma página somente de
leitura. Pessoas autenticadas também podem acessá-la.

A página chama o RPC `list_public_vehicles`, que retorna até 100 atendimentos **recebidos no dia
atual em `America/Sao_Paulo`**, independentemente do status. A ordenação é por previsão de entrega,
com valores ausentes ao final, e depois por recebimento. O resultado inclui ID, placa, final do
chassi, status, caminho da foto e horários de recebimento, previsão e conclusão; não inclui chassi
completo, notas, funcionários ou mensagens.

Na tela, a placa tem prioridade; sem placa aparece o final do chassi ou `Sem identificação`.
`waiting` e `washing` são exibidos como **Aguardando**, `ready` como **Pronto** e
`processing_error` como **Em análise**. A tela mostra a previsão para os não concluídos e o horário
de conclusão para os prontos. Sem foto disponível, aparece um marcador. A página atualiza a cada
10 segundos enquanto está visível e ao voltar a ficar visível.

O bucket `vehicle-photos` é privado. A política anônima usa `is_public_vehicle_photo` para
permitir leitura de fotos associadas a veículos recebidos no dia atual no mesmo fuso; essa função
não aplica o limite de 100 linhas do RPC. A página solicita URLs assinadas com duração de 3.600
segundos. URLs assinadas devem ser tratadas como links temporários de acesso à foto.

O papel `anon` não lê diretamente as tabelas operacionais nem executa as RPCs de alteração. As
rotas de relatórios, exportações, detalhes internos e configurações exigem autenticação.
