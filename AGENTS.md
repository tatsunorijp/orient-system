# Orient System

O Orient System centraliza e simplifica a operação diária de restaurantes. O primeiro cliente é o Orient Food, restaurante japonês no Paraguai. Mantenha o produto reutilizável para diferentes restaurantes, modelos de negócio e formas de operação. Trate as particularidades do Orient Food como configurações da instalação, sem transformá-las em regras gerais.

Entregue funcionalidades utilizáveis em incrementos, preservando a segurança, a escalabilidade e a facilidade de manutenção e de teste.

## Arquitetura e responsabilidades

Cada restaurante tem uma instalação independente (single-tenant), com domínio, site público, Manager, Workers do backend, banco de dados, armazenamento de objetos, variáveis de ambiente, segredos e configurações próprios. Não compartilhe recursos de execução ou dados entre restaurantes.

- `orient-system-management/AGENTS.md` orienta o desenvolvimento do Manager, a aplicação web responsiva de gestão.
- `orient-system-be/AGENTS.md` orienta o desenvolvimento do backend, fonte de verdade para os dados e as regras de negócio.

As configurações existentes nos projetos e a documentação técnica aprovada têm precedência sobre a stack planejada. A base comum prevista é TypeScript em modo estrito, pnpm para pacotes e GitHub Actions para CI/CD. Consulte as tecnologias específicas no `AGENTS.md` da camada afetada.

## Consulta de contexto

Para cada pedido, identifique a funcionalidade e a camada afetadas. Consulte a documentação apenas quando ela ajudar a resolver a tarefa.

1. Procure primeiro a pasta da funcionalidade em `documentation/`. Se houver um índice, use-o para localizar o documento relevante. Por exemplo, `documentation/login/BE/README.md` orienta a consulta sobre o backend de login.
2. Para questões gerais, escolha o arquivo pertinente em `documentation/all/` — `Product.md`, `Functionalities.md`, `Architecture.md`, `Models.md` ou `API.md`.
3. Busque por títulos ou termos específicos e leia só as seções necessárias. Amplie a leitura se faltar contexto ou surgir uma divergência que afete o pedido. Evite carregar toda a documentação a cada tarefa.
