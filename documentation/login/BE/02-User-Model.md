# 02 — Modelo de usuário e sessão

**Versão:** 0.3 · Modelo lógico · 23/12/2026

## User (modelo de domínio)

Base: Models.md geral v0.4, §§1, 2 e 7. Mantém-se um perfil de domínio separado da identidade técnica Better Auth, vinculado por `authSubject`, conforme especificação geral. Nome físico sugerido: `staff_users` para evitar conflito com tabela da biblioteca.

| Campo | Tipo lógico | Regra |
|---|---|---|
| `id` | UUID | PK, gerado automaticamente no servidor |
| `authSubject` | string | Único; referência à identidade Better Auth, interno |
| `name` | string | Obrigatório; nome de exibição, não identificador de login |
| `email` | string | Obrigatório, único e normalizado |
| `role` | UserRole | `owner`, `admin` ou `user` |
| `isActive` | boolean | False quando desativada administrativamente ou bloqueada por tentativas |
| `failedLoginAttempts` | integer | Proposta técnica: contador persistente de falhas consecutivas, 0–10; interno, default 0 |
| `lockedAt` | datetime ou null | Proposta técnica: instante de bloqueio automático; null se não bloqueada por tentativas; interno |
| `lastLoginAt` | datetime ou null | Último login bem-sucedido, servidor; null antes do primeiro login |
| `createdAt` | datetime | Gerado pelo servidor |
| `updatedAt` | datetime | Última alteração do registro, servidor |

```ts
type UserRole = 'owner' | 'admin' | 'user';
```

Os valores minúsculos substituem `OWNER`, `ADMIN`, `USER` da documentação geral v0.4 para esta implementação. Aplicar a mesma representação no domínio, banco e contrato API; labels podem ser localizados no Manager. Usar camelCase no contrato e snake_case no SQL próprio; datas RFC 3339 UTC no contrato. Não introduzir `username` nem `tenantId`. Owner e Admin têm permissões idênticas; somente a ativação/desativação futura de funcionalidades será exclusiva do Owner.

Identidade de autenticação e perfil devem permanecer consistentes. Better Auth é fonte de verdade para credenciais/identificador de login. Definir como manter `name`/`email` sincronizados quando duplicados fisicamente (ou projetá-los da fonte canônica), sem criar caminhos de edição divergentes. Confirmar schema do adapter antes da migration. `authSubject` não é retornado pelo DTO de domínio. Não inferir permissões de dados enviados pelo cliente.

### Editabilidade e invariantes

| Campo | Regra de edição |
|---|---|
| `name` | Próprio usuário ou Owner/Admin |
| `role` | Owner/Admin, inclusive para pares e Owner; proteger último Owner ativo em alterações voluntárias |
| `isActive` | Owner/Admin, exceto desbloqueio por tentativas, que exige script de recuperação |
| `email` | Imutável após criação |
| `id`, `authSubject`, timestamps, `failedLoginAttempts`, `lockedAt` | Campos de sistema, não editáveis por payload |
| Senha | Script de criação/redefinição, não pertence ao perfil |

### Controle de bloqueio (proposta de representação física/lógica)

`lockedAt != null` implica `isActive=false` e contador no limite (10). Conta desativada administrativamente tem `isActive=false` e `lockedAt=null`; o estado de bloqueio não pode ser apagado por PATCH. Contador começa em zero, aumenta a cada senha incorreta de conta ativa e é zerado no login bem-sucedido ou na recuperação. Contagem saturada em 10, atualização atômica, sem perda de incrementos concorrentes. Na décima falha, bloquear e revogar todas as sessões. Recuperação de conta bloqueada restaura atividade, limpa `lockedAt`, zera contador e revoga sessões; reset de conta apenas desativada não a reativa implicitamente. Não expor contador ou motivo técnico no UserDTO inicial. A recuperação do último Owner bloqueado é feita por operador via script protegido.

## Credenciais

Better Auth controla credenciais e hashing. O perfil de domínio não contém campo `password` nem hash. O login usa somente e-mail e senha. Senha mínima de seis caracteres na criação e redefinição (interpretação de “6 dígitos” sem restrição a números); sem exigência de maiúsculas, números ou símbolos. Não truncar nem transformar a senha. Respeitar limite máximo técnico seguro da biblioteca, a documentar. Senha de seis caracteres é fraca para produção; manter proteção de tentativas e registrar risco. Não implementar hashing próprio; não expor credenciais, tokens ou hashes em logs, DTOs de perfil ou seeds. Definir política de normalização de e-mail consistente com a biblioteca e unicidade no banco (proposta: trim/lowercase; não remover pontos ou sufixos `+`).

## Session (modelo lógico)

Better Auth gerencia tabelas de identidade/conta/sessão/verificação compatíveis com a versão escolhida; não duplicar tabela de sessões de autenticação. A seguinte tabela representa necessidades lógicas, não schema físico final:

| Informação | Finalidade |
|---|---|
| `id` | Identificador único da sessão |
| `userId` | Referência à identidade Better Auth (ligada ao perfil por authSubject) |
| `token` | Credencial opaca independente, tratada como segredo pela biblioteca |
| `createdAt` | Instante de criação da sessão/token |
| `expiresAt` | Instante de criação + 604800 segundos |
| `updatedAt` | Metadado da biblioteca, se exigido; não altera o prazo |

Relação: uma identidade tem zero ou muitas sessões. Token único por sessão; índices de consulta por usuário e token conforme schema da biblioteca. Não armazenar tokens em `localStorage` nem expor tokens de outras sessões. Persistir as sessões ativas/válidas no D1; manter registros expirados ou metadado mínimo de expiração somente conforme estratégia segura de classificação/limpeza descrita no arquivo 04. Revogação pode ocorrer por exclusão ou mecanismo equivalente do Better Auth; não exigir coluna `revokedAt` se desnecessária.

### Expiração absoluta vs. deslizante

- Absoluta: o vencimento é fixo no momento de criação. Usar a sessão repetidamente não prolonga a validade.
- Deslizante: o vencimento pode ser prorrogado conforme atividade ou política de refresh.

**Decisão: expiração absoluta de sete dias, contados a partir da criação do token, sem renovação automática.** Novo login não é renovação de token existente; é criação de outra sessão.

Exemplo (UTC): sessão A criada em 23/12/2026 às 15:00 vence em 30/12/2026 às 15:00. Sessão B criada em 25/12/2026 às 15:00 vence em 01/01/2027 às 15:00. A atividade em A ou o login em B não altera a expiração de A. No instante `now >= expiresAt`, a sessão não autoriza requisições.

### Regras de ciclo de vida

| Evento | Efeito |
|---|---|
| Login válido | Nova sessão independente; atualiza lastLoginAt |
| Uso normal | Sessão continua válida até expiresAt; sem refresh |
| Novo login | Sessões anteriores continuam válidas até seu próprio vencimento/revogação |
| Logout | Apenas sessão corrente é revogada |
| Expiração | Sessão deixa de autorizar, sem depender de rotina de limpeza |
| Desativação, bloqueio por tentativas ou redefinição de senha | Todas as sessões da conta são revogadas |
| Reativação/recuperação | Não recupera sessões antigas; exige novo login |

## Primeiro usuário — provisionamento manual

**Valores definidos para a instância Orient Food:**

| Campo | Valor |
|---|---|
| `id` | UUID gerado automaticamente |
| `authSubject` | Gerado/obtido no provisionamento Better Auth |
| `name` | Wellington Tatsunori Asahide |
| `email` | tatsunoripai@gmail.com |
| `role` | `owner` |
| `isActive` | `true` |
| `lastLoginAt` | `null` |
| `failedLoginAttempts` | `0` |
| `lockedAt` | `null` |
| `createdAt`, `updatedAt` | Instante do provisionamento, servidor |

Senha inicial: não informada e não armazenada nesta documentação. O script de criação é obrigatório; operador informa a senha por entrada protegida/secret durante execução de script administrativo, usando mecanismo de criação de credenciais suportado por Better Auth. Não disponibilizar cadastro público para esse fim. Criar identidade e perfil vinculados; repetição não deve sobrescrever senha, papéis ou dados existentes; verificar resultado e impedir duplicidade. Dados reais somente no ambiente privado correto; fixtures fictícias para dev/test. Não incorporar os valores pessoais a seed versionado publicamente.

## Evolução

`UserPermission`, grants, matriz detalhada e feature flags permanecem planejados em Models.md §7 e Functionalities.md §1. Não criar tabelas próprias de grants antes de necessidade. Preparar referências de autoria por UUID de domínio. A mudança de role via PATCH administrativo já entra nesta fase. O schema físico, limite máximo técnico de senha, atomicidade e classificação de expiração exigem validação.
