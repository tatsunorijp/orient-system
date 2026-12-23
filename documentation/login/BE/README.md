# Orient System — Login e usuários

**Versão:** 0.3 · 23/12/2026 · Especificação revisada para implementação do backend. Nenhum código implementado.

## Objetivo

Entregar primeiro a autenticação do Manager, sessões persistentes, identidade do usuário e edição básica de dados. Preparar o sistema para gestão completa de usuários, autorização granular e feature flags em incrementos posteriores.

## Documentos

| Arquivo | Conteúdo |
|---|---|
| [01-Requirements.md](01-Requirements.md) | Requisitos, fluxos e escopo |
| [02-User-Model.md](02-User-Model.md) | Modelo de usuário, credenciais, sessões e Owner inicial |
| [03-API.md](03-API.md) | Contratos HTTP e erros |
| [04-Architecture.md](04-Architecture.md) | Stack, estrutura, segurança e implementação incremental |
| [05-Acceptance-Criteria.md](05-Acceptance-Criteria.md) | Critérios de aceite e decisões pendentes |

## Fonte e precedência

Revisado contra os cinco arquivos gerais v0.4 enviados em 23/12/2026: [Product](../all/Product.md), [Functionalities](../all/Functionalities.md), [Models](../all/Models.md), [API](../all/API.md) e [Architecture](../all/Architecture.md), os seis documentos anteriores de login e as anotações `edit:` e decisões adicionais do responsável.

Para esta funcionalidade, as decisões explícitas mais recentes prevalecem sobre as propostas anteriores. Os documentos gerais permanecem intactos. Em particular, o login passa a ser a primeira funcionalidade do BE, e `UserRole` passa a usar valores minúsculos (`owner`, `admin`, `user`), em vez dos valores maiúsculos do Models.md v0.4. As referências gerais a uma fase posterior de login e aos enums antigos deverão ser sincronizadas futuramente.

- **Definido:** decisão expressa ou requisito recuperado dos documentos gerais e não substituído.
- **Proposto:** detalhe novo para revisão; não confundir com decisão do responsável.
- **Pendente:** ponto que requer confirmação ou validação técnica.

## Escopo e limites

Backend primeiro; sem implementar o Manager, cadastro público, painel completo de usuários, grants, flags, MFA ou e-mail automático. A edição administrativa de nome, papel e estado da conta, os scripts de criação/recuperação, o bloqueio após 10 falhas e a revogação de sessões entram nesta entrega. Owner e Admin têm permissões idênticas; futuramente, apenas Owner poderá ativar/desativar funcionalidades. Essas decisões substituem as restrições de papéis da documentação geral v0.4. IDs, vínculos técnicos, timestamps e controles de segurança são gerados pelo servidor e não são campos editáveis de perfil. E-mail é imutável.

A recuperação manual, inclusive para desbloqueio do último Owner, será uma operação protegida, não uma rota pública. Nenhuma senha real deve constar nesta documentação. Os dados pessoais do Owner inicial são para provisionamento local/privado; não publicar o arquivo de seed com esses dados em repositório público.

## Revisão 0.3

Senha mínima de seis caracteres (interpretação de “6 dígitos”, sem exigir composição numérica); bloqueio persistente após dez senhas incorretas consecutivas por conta, sem desbloqueio por tempo. As decisões de implementação sobre contador, motivo de bloqueio, proteção do último Owner e comandos CLI estão explicitadas nos arquivos 01–05. Nenhum código ou teste foi executado.
