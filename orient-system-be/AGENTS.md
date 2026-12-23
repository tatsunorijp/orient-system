# Orient System — Backend

Siga as diretrizes comuns de `../AGENTS.md` para o produto, a arquitetura e as ferramentas.

O backend é a fonte de verdade para os dados e as regras de negócio. Implemente aqui os casos de uso, a persistência, a autenticação e autorização, as APIs públicas e administrativas, a validação de dados, os cálculos financeiros, a auditoria e as integrações externas.

## Tecnologias previstas

- Hono em Cloudflare Workers, com deploy via Wrangler.
- Cloudflare D1 com Drizzle ORM e armazenamento de objetos no Cloudflare R2.
- Better Auth para autenticação, Zod para validação e OpenAPI para documentar as APIs REST.
- Vitest para testes automatizados.

Verifique a compatibilidade de cada dependência com Cloudflare Workers. Não presuma que APIs do Node.js ou a infraestrutura de um servidor tradicional estejam disponíveis.

Para detalhes, consulte primeiro os arquivos relevantes deste backend. Se necessário, leia apenas a seção pertinente em `../documentation/<funcionalidade>/BE/` ou `../documentation/all/`.
