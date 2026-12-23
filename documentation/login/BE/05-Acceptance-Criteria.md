# 05 — Critérios de aceitação e decisões pendentes

**Versão:** 0.3 · Checklist para implementação · Nenhum teste executado.

## Critérios de aceitação

| ID | Cenário | Resultado esperado |
|---|---|---|
| AC-01 | Conta ativa, e-mail/senha corretos | Nova sessão persistida; acesso protegido permitido; lastLoginAt atualizado |
| AC-02 | Tentativa de login por username/name | Não aceita; login somente por e-mail |
| AC-03 | Senha incorreta ou conta inexistente | Login rejeitado com erro genérico; nenhuma nova sessão válida |
| AC-04 | Conta inativa ou sem perfil válido | Login e acesso protegido negados |
| AC-05 | Sessão válida | Retorna UserDTO correto e expiresAt; não retorna campos internos |
| AC-06 | Token reconhecido apresentado no vencimento ou depois | 401 `SESSION_EXPIRED`; nenhum recurso protegido acessível |
| AC-07 | Logout da sessão A com sessão B ativa | A revogada no servidor e cookie limpo; B permanece válida |
| AC-08 | Sem sessão, token inválido/revogado ou cookie já descartado | 401 `UNAUTHENTICATED`; nenhuma ação protegida |
| AC-09 | Sessão da instalação A enviada à B | Acesso negado, inclusive para usuários com mesmo e-mail |
| AC-10 | Consulta/edição de identidade | Não expõe authSubject, hashes, credenciais ou tokens de outras sessões |
| AC-11 | Primeiras nove senhas incorretas consecutivas de conta ativa | Contador persistente incrementa; conta permanece ativa; erro genérico sem enumeração |
| AC-12 | Novo login em outro dispositivo | Token independente; ambos persistidos e válidos; expiração própria |
| AC-13 | Uso repetido de sessão por sete dias | expiresAt não muda; sem refresh automático; válido imediatamente antes do prazo, inválido em now >= expiresAt |
| AC-14 | Desativar conta com várias sessões | Todas revogadas; novo login negado; reativação não recupera tokens |
| AC-15 | Redefinir senha de conta com várias sessões | Todas revogadas; senha antiga rejeitada; contador zerado; nova credencial segue fluxo seguro |
| AC-16 | Criar Owner manualmente | UUID automático, identidade e perfil vinculados, role owner, isActive true, contador zero, lockedAt e lastLoginAt inicialmente null; nenhum segredo versionado |
| AC-17 | Repetir provisionamento | Não duplica conta nem sobrescreve senha, role ou perfil existente |
| AC-18 | Editar próprio nome com sessão válida | 200 UserDTO atualizado, sincronização da fonte de identidade; não altera expiração |
| AC-19 | Tentar alterar role, email, isActive ou timestamps pela rota /me | Rejeita payload; sem alteração de estado |
| AC-20 | Owner ou Admin editar nome, role ou isActive de outra conta, inclusive administrativa | Mesma autorização; mudança de papel reflete na próxima requisição; desativação revoga todas as sessões do alvo |
| AC-21 | User editar outra conta | 403 `FORBIDDEN` e nenhuma mutação |
| AC-22 | Desativação ou mudança de role administrativa voluntária do último Owner ativo, inclusive concorrente | 409 `LAST_OWNER`; bloqueio automático é exceção, testada em AC-38 |
| AC-23 | Origem/CSRF inválido em mutação | Rejeição sem alteração de dados |
| AC-24 | Tentar cadastro/reset público ou bypass via rotas nativas | Operação indisponível/negada; nenhum usuário/sessão indevidos |
| AC-25 | Reset/desativação concorrente com login | Nenhuma sessão antiga ou não autorizada sobrevive; sem sucesso falso em falha parcial |
| AC-26 | Sessão válida sem permissão | 403, distinto de expiração; sessão continua válida |
| AC-27 | Erro de banco/infraestrutura durante validação | Falha fechada, erro 500/503; não informa falsamente sessão expirada |
| AC-28 | Inspecionar logs e respostas privadas | Sem segredos, cache indevido, stack traces ou detalhes internos |
| AC-29 | Criar/resetar senha com 5 caracteres | Rejeição sem criar conta ou alterar credenciais |
| AC-30 | Criar/resetar com senha de exatamente 6 caracteres (incluindo exclusivamente números ou exclusivamente letras) | Sucesso, sem exigência de composição; hashing Better Auth |
| AC-31 | Décima senha incorreta consecutiva, inclusive em dispositivos diferentes | isActive=false, lockedAt registrado, contador 10, todas as sessões revogadas e nenhuma nova sessão |
| AC-32 | Conta bloqueada tenta login com senha correta ou aguarda | Login negado, sem desbloqueio por tempo, erro genérico |
| AC-33 | Login correto após 1–9 falhas | Contador volta a zero; próxima falha conta como primeira |
| AC-34 | Falhas concorrentes, inclusive a nona e décima | Nenhum incremento perdido; bloqueio efetivo, sem sessões utilizáveis após bloqueio |
| AC-35 | Recuperar senha de conta bloqueada via script | isActive=true, lockedAt=null, contador zero, todas as sessões antigas inválidas; nova senha aceita |
| AC-36 | Owner/Admin tenta reativar conta bloqueada via PATCH | 409 `ACCOUNT_LOCKED`; permanece bloqueada até recuperação de senha |
| AC-37 | Reset de conta desativada administrativamente | Senha alterada e sessões revogadas; permanece inativa até reativação administrativa (proposta) |
| AC-38 | Último Owner sofre dez falhas | Bloqueio efetivo; script protegido recupera a conta sem depender de login administrativo |
| AC-39 | Owner/Admin tenta alterar e-mail ou campos técnicos | Rejeição 422, inclusive quando e-mail enviado é igual ao existente; nenhum bypass nativo |
| AC-40 | Script de criação com roles owner/admin/user e e-mail único | Cria perfil e identidade vinculados, UUID automático, conta ativa; sem cadastro público |
| AC-41 | Comparar política Owner/Admin para ações desta etapa | Mesmas permissões e restrições, inclusive edição de pares e alteração de role |
| AC-42 | JSON malformado, falha de infraestrutura, e-mail inexistente ou rate limit antes de validar senha | Não incrementa contador de conta; sem criação de usuário ou indicação de existência |
| AC-43 | Reiniciar Worker ou usar outra origem após falhas | Contagem persiste no D1, por conta, sem reset por IP, sessão ou reinício |
| AC-44 | Script aponta para instância/ambiente incorreto ou falha durante operação | Interrompe com erro; sem sucesso falso, vazamento de senha ou acesso indevido |
| AC-45 | Bloqueio/reset concorre com login correto ou falha de credencial antiga | Ordem consistente por conta; nenhum token antigo sobrevive; falhas obsoletas não reativam nem contaminam estado pós-reset |
| AC-46 | Reativar conta apenas desativada por Owner/Admin | Permitido sob política administrativa; sessões antigas não voltam a funcionar |
| AC-47 | Script tenta criar e-mail duplicado com outra capitalização | Rejeição conforme normalização, sem sobrescrever senha, perfil ou papel |

## Estratégia de testes

- Unitários: regras próprias, expiração com relógio controlado, validação de edição, políticas de papel e último Owner.
- Integração HTTP realista Workers/D1: migrations, login nativo, múltiplas sessões, revogação, reset manual, concorrência, consistência do perfil, expiração reconhecida, ausência de cookie, isolamento.
- Contrato: schemas Zod/OpenAPI das rotas próprias; verificar protocolo real Better Auth, cookies e códigos nativos com a versão pinada; envelopes e DTOs sem secrets.
- Segurança: CSRF/CORS, mass assignment, IDOR, login rate limit por origem, bloqueio por conta e concorrência, endpoints nativos desabilitados, bypass por usuário inativo e cache de sessão.
- Sem esperar sete dias: relógio injetado nas regras próprias ou fixtures de sessão controladas em banco isolado, respeitando a biblioteca. Usar dois bancos/secrets de teste; nunca credenciais reais do Owner. E2E do Manager em incremento posterior.

## Decisões fechadas

| Tema | Resultado |
|---|---|
| Identificador de login | E-mail apenas; sem username |
| Role | `owner`, `admin`, `user` em minúsculas |
| Expiração | Absoluta; 604800 segundos desde criação do token |
| Refresh | Sem renovação automática |
| Sessões simultâneas | Permitidas, independentes e persistidas |
| Logout | Sessão corrente apenas |
| Desativação/reset | Revogam todas as sessões do usuário |
| Owner inicial | Provisionamento manual, valores no arquivo 02 |
| Expiração em API própria | 401 `SESSION_EXPIRED` se reconhecida; demais 401 `UNAUTHENTICATED` |
| Edição de usuário | Nome, role, isActive editáveis por Owner/Admin; próprio nome por todos; e-mail imutável e campos técnicos read-only |
| Papéis administrativos | Owner/Admin iguais; única diferença futura: ativação/desativação de funcionalidades exclusiva de Owner |
| Senha | Mínimo 6 caracteres, sem composição obrigatória (interpretação de “6 dígitos”) |
| Bloqueio | 10 falhas consecutivas por conta; isActive=false, revogação global; recuperação de senha para desbloqueio |
| Scripts | Criação de contas e recuperação/reset obrigatórios, sem login prévio para operador autorizado |
| MFA/e-mail/cadastro público | MFA e e-mail automático adiados; cadastro público desabilitado |

## Decisões pendentes ou propostas para revisão

| ID | Tema | Estado / proposta |
|---|---|---|
| D-01 | Versão Better Auth, Drizzle e D1 | Pinar e provar compatibilidade, migrations, sessão sem refresh, integração de bloqueio e scripts |
| D-02 | Classificação de sessão expirada | Validar lookup/retenção segura e limpeza; cookie ausente não pode ser distinguido de cookie descartado |
| D-03 | Scripts | Confirmar interface e acesso autorizado ao binding D1 remoto; mecanismo Better Auth de redefinição/entrega segura, sem reset público |
| D-04 | Editabilidade | Nome, role e isActive aprovados como campos de negócio; interpretação: ID, vínculo técnico, timestamps e controles de segurança não editáveis. Senha via script |
| D-05 | Rotas e DTOs | PATCH /admin/users/me; SessionDTO com expiresAt, sem grants/flags; ACCOUNT_LOCKED para tentativa administrativa de reativação; validar contrato |
| D-06 | Bloqueio e recuperação | Contagem consecutiva, reset no login correto, contador persistente e lockedAt para distinguir bloqueio de desativação administrativa; reset não reativa conta apenas desativada. Proteção voluntária do último Owner mantida, bloqueio automático é exceção |
| D-07 | Política técnica de senha e antiabuso | Mínimo 6 caracteres sem composição e limite de 10 falhas definidos; validar máximo técnico, normalização e rate limit complementar por origem. Registrar risco de senha curta e bloqueio malicioso |
| D-08 | Cookies/CSRF | Cookie host-only HttpOnly/Secure/SameSite=Lax; validar subdomínios, proteção CSRF e exposição de token nativo |
| D-09 | Consistência de identidade e auditoria | Validar fonte canônica, esquema físico, atomicidade de contador/revogação/reset, reconciliação e auditoria mínima |

Nenhuma pendência reabre as decisões expressas de igualdade de Owner/Admin, e-mail imutável, limite de 10, scripts obrigatórios ou prazo de sessão.

## Definition of Done

- Documentação geral e anotações confrontadas; divergências de roadmap, enum e permissões reconhecidas. Propostas de API/campos/autorizações revisadas antes de congelar contrato.
- Prova técnica executada; migrations reproduzíveis por instalação; nenhum segredo ou dado pessoal de seed real em repositório público.
- Login, sessão fixa, múltiplas sessões, logout, guard, edição de nome/role/isActive, desativação, bloqueio persistente, scripts de criação e recuperação operacionalizados com segurança.
- Erros de sessão distinguidos conforme contrato, inclusive teste de token reconhecido expirado; limitações de ausência de cookie documentadas.
- Todos os critérios aplicáveis executados e aprovados; nenhuma rota administrativa acessível anonimamente. Nenhum bypass via rotas nativas ou conta inativa.
- Provisionamento inicial seguro, revogação concorrente, igualdade Owner/Admin, proteção voluntária do último Owner e recuperação do último Owner bloqueado validados; falhas de dependências não autorizam acesso.
- Frontend, painel completo, grants, flags, MFA e e-mail automático não são necessários para concluir este incremento.
