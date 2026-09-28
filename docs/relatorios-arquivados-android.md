# Relatórios de visita arquivados no Android

Implementação de 28/09/2026, posterior ao commit `f1cb568`.

## Encerramento e recuperação

- O PDF com a assinatura é gerado em arquivo privado de nome único, com `AtomicFile`, antes de confirmar o encerramento.
- A referência ao arquivo e seu SHA-256 são registrados na tabela `relatorio_arquivado`, na mesma transação da visita, respostas, apontamentos e auditoria/outbox.
- Se a geração ou a transação falhar, o encerramento não é confirmado. A assinatura ainda presente na tela pode ser usada para tentar novamente.
- Após reiniciar o aplicativo, abrir a visita e tocar em **Abrir relatório** recupera o arquivo emitido, sem recalcular o roteiro ou substituir a assinatura.
- A recuperação usa o banco separado por conta, exige a conta emissora e acesso local ao módulo da unidade, e confere a integridade do arquivo.
- A migração Room 10 → 11 adiciona a tabela sem apagar registros. A importação de snapshots não limpa o arquivo nem sua referência.

## Limites atuais

O arquivo é local. Desinstalar o aplicativo, apagar seus dados ou perder o aparelho pode eliminar a única cópia, caso não tenha sido compartilhada. Upload e recuperação pelo servidor continuam pendentes.

Visitas encerradas antes desta alteração não recebem um PDF retroativo. Ausência ou corrupção do arquivo gera mensagem explícita e não reabre a visita.

Uma interrupção entre a gravação do arquivo e o commit pode deixar um arquivo órfão privado; a visita permanece aberta. Não existe ainda rotina de limpeza desses órfãos. A geração mantém uma transação de escrita aberta e precisa de avaliação em aparelhos com relatórios grandes.

O PDF preserva o traçado de assinatura da emissão. A recuperação separada do PNG para outras saídas, como o dossiê, continua pendente.

## Evidência disponível

`assembleDebug` concluído com sucesso durante a implementação. Ainda não há comprovação em aparelho de morte do processo, falta de espaço, troca de conta, corrupção do arquivo ou atualização de uma instalação com banco na versão 10. Compilação não substitui essas verificações.
