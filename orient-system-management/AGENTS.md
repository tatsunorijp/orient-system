# Orient System — Manager

Siga as diretrizes comuns de `../AGENTS.md` para o produto, a arquitetura e as ferramentas.

O Manager é a aplicação web responsiva que proprietários, administradores e funcionários usam para gerenciar as operações diárias do restaurante.

## Tecnologias previstas

- Desenvolva a interface com React, TypeScript em modo estrito e Vite.
- Use Tailwind CSS e reutilize os componentes do design system próprio. Consulte no Figma as telas e os estados relevantes para a tarefa.
- Use React Router para navegação e TanStack Query para consultar, atualizar e manter em cache os dados do servidor.
- Use Vitest para testes unitários e de componentes e Playwright para fluxos de ponta a ponta.

## Integração com o backend

Consuma a API REST conforme o contrato OpenAPI da funcionalidade. O backend é a fonte de verdade para dados, regras de negócio, permissões e cálculos financeiros. Use a validação no cliente para orientar o usuário e trate as respostas de erro do servidor.
