# 01 — Requisitos de autenticação

**Versão:** 0.3 · Backend inicial · 23/12/2026

## Contexto

Orient System é um sistema de gestão compartilhado, com instalações single-tenant independentes (Worker, D1, domínio e secrets por cliente). O Manager exige autenticação; o site público não depende da sessão administrativa. O login, antes previsto para etapa posterior, será a primeira funcionalidade do backend.

## Requisitos funcionais

| ID | Requisito | Status |
|---|---|---|
| AUTH-01 | Autenticar com Better Auth. | Definido |
| AUTH-02 | Login exclusivamente por e-mail e senha; sem username ou login por name. | Definido |
| AUTH-03 | Cada sessão expira sete dias (604800 s) após a criação do token; sem renovação automática. | Definido |
| AUTH-04 | Cada novo login cria uma sessão independente; múltiplas sessões válidas da mesma conta coexistem e são persistidas. | Definido |
| AUTH-05 | Logout revoga apenas a sessão corrente no servidor e limpa a credencial do cliente. | Definido (logout corrente conforme documentos gerais) |
| AUTH-06 | Recuperação de senha manual, sem e-mail automático, por script administrativo; redefinir a senha revoga todas as sessões. | Definido; mecanismo técnico a validar |
| AUTH-07 | Adiar autenticação de dois fatores. | Definido |
| AUTH-08 | Proteger recursos administrativos no servidor, validar conta ativa e preparar autorização incremental. | Definido |
| AUTH-09 | Consultar identidade e sessão autenticadas. | Definido nos contratos gerais |
| AUTH-10 | Desativar conta impede login e revoga todas as sessões; reativar não restaura sessões antigas. | Definido (reativação sem restaurar é consequência da revogação) |
| AUTH-11 | Requisição com sessão reconhecidamente expirada recebe erro específico de sessão expirada; Manager deverá exigir login novamente. | Definido; transporte/detecção detalhados no contrato API |
| AUTH-12 | Criar manualmente o primeiro Owner via script reutilizável, com ID gerado pelo servidor, conforme arquivo 02. | Definido |
| AUTH-13 | Disponibilizar endpoint para editar dados do usuário. | Definido; nome, role e isActive editáveis por Owner/Admin; e-mail imutável |
| AUTH-14 | Não permitir cadastro público. | Definido nos documentos gerais |
| AUTH-15 | Owner e Admin têm permissões iguais; somente ativação/desativação de funcionalidades será exclusiva do Owner no futuro. | Definido |
| AUTH-16 | Senha mínima de 6 caracteres, sem regras de composição. | Definido; interpretação de “dígitos” como caracteres |
| AUTH-17 | Bloquear a conta na décima tentativa consecutiva de senha incorreta; isActive=false, revogação global de sessões; desbloqueio somente por recuperação de senha. | Definido; contagem consecutiva proposta |
| AUTH-18 | Entregar scripts administrativos para criar contas e recuperar/redefinir senhas, inclusive conta bloqueada. | Definido |

## Fluxos

### Login

1. Manager envia `email` e `password` a Better Auth. O protótipo deverá substituir `Correo electrónico o usuario` por `Correo electrónico`, sem alteração de frontend nesta entrega.
2. Backend valida as credenciais e verifica o perfil ativo. Não emite sessão utilizável para conta inativa ou sem perfil válido.
3. Em sucesso, cria token independente, persiste a sessão no D1, estabelece cookie seguro e registra `lastLoginAt`.
4. Em falha, retorna erro genérico de credenciais/conta no login (sem revelar existência ou situação da conta); não cria sessão válida. Contabilizar senha incorreta de conta ativa conforme política de bloqueio abaixo. Aplicar rate limit adicional contra abuso.

### Sessão existente e expiração

Ao abrir o Manager, consultar a sessão no backend. Cada rota protegida valida a sessão, a expiração e a conta ativa. Requisições normais não estendem o prazo. Login posterior, mesmo em outro dispositivo, não substitui nem estende sessões anteriores.

Uma credencial apresentada e reconhecida como expirada recebe HTTP 401 com `SESSION_EXPIRED`. Se não houver cookie (inclusive quando o navegador já o descartou), ou se a credencial for inválida/revogada e não houver identificação segura da expiração, retorna 401 `UNAUTHENTICATED`. Ambos exigem login no futuro Manager; 403 de autorização não encerra automaticamente uma sessão válida. O backend não redireciona por HTTP para tela de login: devolve erro estruturado para o frontend tratar.

### Logout

Revogar a sessão utilizada na requisição e limpar o cookie correspondente. Outros dispositivos continuam autenticados. Não implementar botão/endpoint de logout global para o usuário nesta entrega. A revogação global é obrigatória nas operações de desativação e reset.

### Bloqueio por tentativas de login

- Contador persistente por conta, compartilhado entre dispositivos/IPs e reinícios; iniciar em zero. Proposta: contar apenas falhas consecutivas de senha de uma conta ativa, normalizando o e-mail antes da identificação. Login bem-sucedido zera o contador. Requisições rejeitadas antes da verificação de senha (JSON inválido, rate limit, falha de infraestrutura) não contam; e-mail inexistente não cria conta nem contador de usuário.
- Da primeira à nona falha, a conta permanece ativa. Na décima, definir `isActive=false`, registrar motivo de bloqueio e revogar todas as sessões. Sem nova sessão válida; tentativas posteriores, mesmo com senha correta, não desbloqueiam a conta. Sem desbloqueio automático por tempo.
- O bloqueio vale para todos os papéis, inclusive o último Owner. O script de recuperação protegido deve funcionar mesmo sem sessão administrativa ativa. Evitar enumeração: mesma mensagem genérica no login para senha errada, conta inexistente, bloqueada ou desativada. Rate limiting por origem é proteção complementar, não substituto do contador por conta.
- O bloqueio por tentativas pode ser explorado para interromper o acesso de terceiros; manter mitigação de abuso, auditoria e procedimento de recuperação disponível. A regra de dez falhas permanece conforme decisão do responsável.

### Recuperação manual e desativação

Entregar dois scripts reutilizáveis: criação de conta (`owner`, `admin` ou `user`) e recuperação/redefinição de senha. O operador autorizado verifica a identidade fora do sistema; a senha nova é informada por entrada protegida, usando mecanismo de credenciais suportado pelo Better Auth. Nunca recuperar a senha antiga, escrever senha em texto claro, editar hashes improvisados ou expor reset público. Senha mínima de seis caracteres, sem composição obrigatória; não há envio automático de e-mail nem MFA.

Reset revoga todas as sessões, zera o contador e, se a conta estiver bloqueada por tentativas, remove o bloqueio e restaura `isActive=true` ao concluir com sucesso. Proposta: reset de conta desativada administrativamente não a reativa implicitamente; Owner/Admin podem reativá-la por edição administrativa, desde que não esteja bloqueada por falhas. Não permitir que o PATCH de `isActive` contorne a recuperação de conta bloqueada. Reativação não restaura tokens antigos. Todas as ações exigem novo login após revogação.

Desativação administrativa impede login e revoga todas as sessões. Preservar a proteção anterior contra desativação ou mudança de papel voluntária que retire o último Owner ativo; bloqueio automático é exceção obrigatória. O script permite recuperar o último Owner sem login prévio. Não impedir o bloqueio automático para contornar essa regra.

### Minha conta e edição de usuários

Todos os papéis podem consultar a própria identidade e editar o próprio `name` via endpoint dedicado. Owner e Admin podem editar `name`, `role` e `isActive` de qualquer conta, inclusive a própria, de pares ou do outro papel administrativo, sob as mesmas regras de segurança. Role deve pertencer ao enum; mudanças refletem na próxima requisição. `user` não edita outras contas nem eleva o próprio papel.

E-mail é imutável após criação. Interpretar “todos os campos” como os campos de negócio: `id`, `authSubject`, `lastLoginAt`, `createdAt`, `updatedAt`, contador e estado técnico do bloqueio são controlados pelo servidor; senha é alterada pelo script de recuperação, nunca pelo PATCH genérico. Não antecipar listagem, cadastro via API ou painel completo.

## Papéis e autorização

| Valor persistido/API | Responsabilidade |
|---|---|
| `owner` | Mesmas permissões de Admin nesta fase; futuramente, somente Owner ativa/desativa funcionalidades. |
| `admin` | Mesmas permissões de Owner nesta fase, inclusive edição de outros usuários e papéis. |
| `user` | Consulta sessão e edita próprio nome; acesso operacional restrito conforme futuras funcionalidades. |

A decisão mais recente substitui as antigas restrições de Admin (não gerenciar pares/Owner, permissões exclusivas de Owner etc.) dos documentos gerais. Não criar distinções adicionais entre Owner/Admin. A proteção do último Owner é uma invariante de conta aplicada igualmente aos dois atores, não uma permissão exclusiva. Grants e flags ficam fora desta entrega; a única diferença futura definida é a ativação/desativação de funcionalidades, exclusiva do Owner.

Autenticação determina identidade; autorização determina operações permitidas. Roles e conta ativa devem ser validadas no servidor com dados atuais, sem confiar no cliente. Preservar interface de política de autorização.

## Fora do escopo inicial

Cadastro público, provedores sociais, listagem e criação via UI/API, gestão completa de usuários, alteração de e-mail, recuperação automática, MFA, gestão de permissões/flags e implementação do frontend. Os scripts, a alteração de role via PATCH administrativo, a edição de perfil e o bloqueio/recuperação estão incluídos.

**Fontes:** Functionalities.md §1, §1.1; Product.md §§4–5; API.md §§1.2 e 3; anotações de 23/12/2026 no arquivo anterior 01 e na mensagem de revisão.
