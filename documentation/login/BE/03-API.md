# 03 — Contrato de autenticação

**Versão:** 0.3 · API v1 · Contrato para implementação, não executado.

## Convenções

Conforme API.md geral v0.4: HTTPS, JSON UTF-8, camelCase, UUIDs, datas RFC 3339 UTC. Base ilustrativa `https://api.orientfood.com.py`. Better Auth montado em `/api/auth/*` (fora de `/api/v1`); endpoints próprios sob `/api/v1/admin/*`. Não implementar outro sistema de login/senha nem duplicar endpoints nativos. Cookies de sessão opacos, HttpOnly, Secure, SameSite=Lax, host-only; Manager usa `credentials: include`. CORS allow-list e proteção Origin/CSRF para mutações. Nenhum tenantId.

## Operações do primeiro incremento

| ID | Método e rota | Acesso | Entrada / retorno |
|---|---|---|---|
| API-01 | POST `/api/auth/sign-in/email` | Público, rate limit | `{email,password}`; sessão nativa + Set-Cookie |
| API-02 | GET `/api/v1/admin/session` | Sessão válida | `200` envelope com identidade autenticada |
| API-03 | POST `/api/auth/sign-out` | Sessão corrente | Contrato nativo; revoga sessão corrente e limpa cookie |
| API-04 | Rotas próprias protegidas | Sessão válida + autorização | Resultado ou erro estruturado |
| API-05 | PATCH `/api/v1/admin/users/me` | Sessão válida, todos os papéis | `{name}`; `200` UserDTO atualizado (proposta de rota/campos) |
| API-06 | PATCH `/api/v1/admin/users/{id}` | `owner` ou `admin`, permissões idênticas | `{name?,role?,isActive?}`; `200` UserDTO atualizado |

As rotas de login/logout seguem o protocolo da versão pinada de Better Auth; validar forma de resposta, códigos nativos, exposição de token e requisitos CSRF em Workers/D1 antes de congelar contrato de integração. Não mudar o protocolo nativo por suposição. Garantir que rotas nativas adicionais de cadastro, alteração de credenciais, e-mail ou perfil não permitam contornar regras do domínio. O endpoint próprio de sessão é a interface estável do Manager.

API-06 recupera o PATCH administrativo geral e inclui alteração de role; Owner/Admin têm autorização idêntica inclusive para editar pares e Owner, observadas invariantes de segurança. API-05 permanece para edição do próprio nome. Não implementar listagem, criação de usuários via API ou endpoints de grants. Criação e recuperação são executadas por scripts protegidos, sem rotas públicas.

## Login

```http
POST /api/auth/sign-in/email
Content-Type: application/json

{"email":"usuario@example.com","password":"<password>"}
```

Sucesso: resposta nativa Better Auth e cookie; o Manager consulta `/api/v1/admin/session` para receber o perfil de domínio. Falha: credenciais inválidas, conta ausente ou inativa não devem permitir enumeração de contas. Não aceitar `username`, `role` ou `isActive` do cliente para login. Contabilizar falhas consecutivas de senha por conta ativa; na décima, bloquear (isActive=false), registrar bloqueio e revogar todas as sessões. Login correto zera o contador se a conta estiver ativa; conta bloqueada exige reset pelo script. Não revelar contador ou estado da conta no erro público. Rate limit adicional pode retornar 429 conforme contrato nativo; não confundir bloqueio persistente com limitação temporária por origem. A resposta nativa não deve expor hashes, credenciais de outras sessões ou informações internas; para o Manager, não usar nem persistir token acessível a JavaScript. Validar se a versão selecionada retorna token nativo no corpo e restringir sua exposição conforme integração suportada.

## Consulta de sessão

```ts
type UserRole = 'owner' | 'admin' | 'user';
type UserDTO = {
  id: string; name: string; email: string; role: UserRole;
  isActive: boolean; lastLoginAt: string | null;
  createdAt: string; updatedAt: string;
};
type SessionDTO = {
  user: UserDTO;
  expiresAt: string;
};
```

Proposta de projeção inicial: `expiresAt` informa vencimento fixo e é campo novo em relação ao contrato geral; `permissions` e `enabledFeatures` previstos no API.md v0.4 entram quando esses módulos forem implementados. Não retornar arrays de permissões fictícias ou tratar flags como autorização. Caso seja adotado token CSRF explícito, documentar campo `csrfToken` e header correspondente no contrato após validar estratégia de proteção. `authSubject` é interno.

```json
{
  "data": {
    "user": {
      "id": "dc341a56-2e47-4f2c-b118-08bbd59bb501",
      "name": "Ana Martínez",
      "email": "ana@example.com",
      "role": "admin",
      "isActive": true,
      "lastLoginAt": "2026-12-23T15:00:00Z",
      "createdAt": "2026-12-22T15:00:00Z",
      "updatedAt": "2026-12-23T15:00:00Z"
    },
    "expiresAt": "2026-12-30T15:00:00Z"
  }
}
```

Exemplo fictício. Consultar sessão não renova vencimento. `Cache-Control: no-store` para respostas privadas de sessão/perfil.

## Edição de usuário

PATCH `/api/v1/admin/users/me`: `{ "name": "Ana Martínez" }`, todos os papéis. PATCH `/api/v1/admin/users/{id}`: `{ "name": "Ana Martínez", "role": "admin", "isActive": true }`, exclusivamente Owner ou Admin, inclusive para contas administrativas e a própria. Campos opcionais; pelo menos um presente. Ambos retornam `200 {"data": UserDTO}`. Validar enum, tipos, nome, alvo e autorização; rejeitar campos extras, payload vazio e e-mail mesmo se idêntico ao atual. Campos omitidos permanecem inalterados.

Não aceitar `email`, `password`, `id`, `authSubject`, `lastLoginAt`, `createdAt`, `updatedAt`, `failedLoginAttempts` ou `lockedAt`. A rota /me não aceita role/isActive. Alteração de senha somente pelo script. Alteração de role deve refletir nas permissões na próxima requisição, sem confiar em claims antigos. Desativação revoga todas as sessões antes de informar sucesso. Reativação de conta administrativamente desativada é permitida; reativação de conta bloqueada por falhas exige recuperação da senha, e não PATCH (409 `ACCOUNT_LOCKED`, proposta de código para rota administrativa). Reativar não restaura tokens anteriores. Impedir alteração voluntária que retire o último Owner ativo (desativação ou mudança de role); bloqueio automático por tentativas não é impedido. Registrar ações críticas sem segredos.

## Operações administrativas fora da API pública

- Script de criação: name, email, role e senha via entrada protegida; `isActive=true`, ID automático; validação mínima de seis caracteres; rejeita duplicidade sem sobrescrever.
- Script de recuperação: identifica conta pelo e-mail imutável, recebe nova senha com mínimo de seis caracteres, revoga todas as sessões, zera contador e desbloqueia conta bloqueada por tentativas. Preserva desativação administrativa quando não se trata de bloqueio. Não depende de uma sessão de Owner/Admin.

Os scripts devem reutilizar os casos de uso de acesso e mecanismos Better Auth; nomes e modo de execução propostos no arquivo 04.

## Erros de recursos próprios

Envelope de API.md geral, com código estável; mensagens ilustrativas em espanhol e `requestId` gerado no servidor. Rotas nativas Better Auth mantêm protocolo próprio; o cliente deve mapeá-lo sem depender de texto da mensagem.

| HTTP | Código | Situação |
|---|---|---|
| 401 | `SESSION_EXPIRED` | Credencial apresentada e reconhecida com prazo expirado |
| 401 | `UNAUTHENTICATED` | Sessão ausente, inválida, revogada, conta desativada ou perfil ausente |
| 403 | `FORBIDDEN` | Sessão válida, mas sem permissão para ação/alvo |
| 403 | `CSRF_INVALID` | Verificação de origem/CSRF falhou |
| 400 | `INVALID_JSON` | JSON malformado |
| 422 | `VALIDATION_ERROR` | Campos inválidos/desconhecidos ou payload vazio |
| 404 | `NOT_FOUND` | Alvo inexistente em operação autorizada |
| 409 | `LAST_OWNER` | Alteração administrativa voluntária retiraria o último Owner ativo |
| 409 | `ACCOUNT_LOCKED` | Tentativa administrativa de reativar conta bloqueada sem reset (proposta; não usar em login público) |
| 429 | `RATE_LIMITED` | Limite de tentativas; Retry-After quando possível |
| 500/503 | `INTERNAL_ERROR` / `SERVICE_UNAVAILABLE` | Falha interna ou indisponibilidade |

Exemplo de sessão expirada em requisição protegida:

```http
HTTP/1.1 401 Unauthorized
Content-Type: application/json
Cache-Control: no-store
```

```json
{
  "error": {
    "code": "SESSION_EXPIRED",
    "message": "Tu sesión ha expirado. Inicia sesión nuevamente.",
    "requestId": "req-123"
  }
}
```

### Comportamento futuro do Manager

- `SESSION_EXPIRED`: limpar estado autenticado, apresentar mensagem de expiração e encaminhar para login.
- `UNAUTHENTICATED`: limpar estado autenticado e encaminhar para login (sem afirmar que expirou).
- `FORBIDDEN`: apresentar falta de permissão, sem encerrar a sessão válida.
- Falha de rede/5xx: apresentar erro recuperável; não assumir logout.

**Limitação técnica importante:** se o navegador já descartou um cookie expirado, a requisição não contém token e o backend não consegue distinguir esse caso de uma requisição originalmente anônima. Também não pode adivinhar expiração de um token que não reconhece. Nesses casos usar `UNAUTHENTICATED`. Se o token expirado ainda é apresentado e reconhecível, `SESSION_EXPIRED` é obrigatório. O guard deverá preservar essa distinção sem aceitar tokens expirados, conforme prova de conceito no arquivo 04. Não estender a validade da sessão para obter esse código. Ambas as respostas 401 permitem ao Manager exigir novo login.

**Fontes:** API.md geral §§1, 1.2, 1.3 e 3; Models.md §7; anotações de revisão de 23/12/2026.
