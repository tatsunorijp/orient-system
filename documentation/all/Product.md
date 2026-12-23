# Restaurant Management System — Product

**Versão:** 0.4 · 22/12/2026 · Especificação incremental · Primeiro cliente: Orient Food

Este documento define o produto. [Functionalities](Functionalities.md), [Models](Models.md), [API](API.md) e [Architecture](Architecture.md) detalham seus requisitos. Não representa código já implementado.

## 1. Visão e objetivos

Produto de gestão operacional de restaurantes: catálogo, disponibilidade, horários, pedidos, acompanhamento financeiro e, posteriormente, controle de usuários. O Orient Food é o piloto. O produto comercial é o sistema de gestão compartilhado; o site público é um projeto visual sob medida para cada cliente. O objetivo é entregar funcionalidades utilizáveis progressivamente, evitando investir cedo demais em infraestrutura ou módulos ainda desnecessários.

## 2. Implantação Single-tenant

![Instâncias independentes](assets/instances.svg)

Cada cliente possui sua própria instância Cloudflare: site, manager, API Worker, banco D1, bucket R2, domínio/HTTPS, configurações e secrets independentes. Inicialmente uma instância equivale a um restaurante físico. Não há Tenant, tenantId, seleção de organização ou banco compartilhado. Conta Cloudflare centralizada é proposta operacional, não isolamento administrativo absoluto; ambientes local/staging/produção separados. Domínios preferencialmente de propriedade dos clientes. Nomes e domínios nos exemplos são ilustrativos.

## 3. Dois repositórios no primeiro cliente

| Repositório | Responsabilidade |
|---|---|
| `OrientFoodSPA` (existente) | Site sob medida: design, layout, identidade visual, logo, imagens institucionais, textos e funcionalidades próprias. |
| `restaurant-management-system` (nome proposto) | Manager, backend REST, contratos, schema/migrations D1, testes, documentação e automação de infraestrutura. |

O segundo é o produto comum, sem forks por cliente. O site de cada futuro cliente pode ter seu próprio repositório (dois repositórios no contexto de cada cliente: seu site + o sistema comum). Esta organização é uma proposta para manter deploys independentes. O site utiliza somente contratos públicos da API; não acessa tabelas nem credenciais. O banco é serviço Cloudflare, não dados reais versionados no Git. Não haverá template visual obrigatório, editor de site ou migração do OrientFoodSPA nesta fase. Logo e identidade visual permanecem estáticos no site; produtos, disponibilidade e horários são exemplos de dados dinâmicos do BE.

![Fronteiras dos repositórios](assets/repositories.svg)

## 4. Pessoas e jornadas

| Pessoa | Objetivo |
|---|---|
| Visitante | Consultar o site específico do restaurante e enviar pedido pelo fluxo que esse site oferecer. |
| Owner | Acesso completo; habilitar funcionalidades, gerenciar admins e permissões (fase posterior). |
| Admin | Operação completa exceto funções exclusivas do Owner; correções de pedidos finalizados, reabertura e cadastro retroativo. |
| User | Operação de pedidos ativos e outras permissões autorizadas; não edita finalizados nem cadastra retroativamente. |
| Operador da plataforma | Provisionar, atualizar e recuperar instâncias; sem acesso rotineiro aos dados comerciais. |

Fluxo piloto: site atual → cliente envia mensagem no WhatsApp → funcionário registra pedido no manager → preparo → entrega/retirada → pagamento registrado manualmente. O botão existente não implica integração Meta/IA nem registro automático.

![Jornada inicial](assets/order-journey.svg)

## 5. Escopo e incrementalidade

| Etapa | Entrega |
|---|---|
| 1 — Fundação e catálogo | Projeto, schema, CRUD produtos/categorias, disponibilidade, imagens e horários; local/staging privado. |
| 2 — Operação | Cadastro manual de pedidos, Kanban, histórico, pagamentos simples, relatórios básicos; piloto privado. |
| 3 — Acesso | Better Auth, login, sessões de 7 dias, recuperação manual, gestão de usuários, RBAC e permissões, flags Owner. Obrigatório antes de abrir o manager a funcionários pela internet sem perímetro privado. |
| 4 — Expansão | Testar segunda instância, automação de onboarding e integração de sites sob medida quando solicitada. |
| Futuro | Pedido direto via site, WhatsApp Cloud API + IA, MFA, recuperação automática por e-mail, estoque, adicionais, despesas, Control Plane. |

A ordem das fases pode ser ajustada à necessidade operacional. Criar interfaces e fronteiras de autorização desde o começo, sem desenvolver o módulo completo de acesso antes das funcionalidades. Não publicar endpoints administrativos sem proteção. Sem ProductVariant, pagamentos parciais, múltiplos métodos ou processamento de cartão no MVP.

![Roadmap](assets/roadmap.svg)

## 6. Critérios de sucesso

- Catálogo, disponibilidade e horários administráveis, independentemente da integração do site.
- Pedidos preservam snapshots; alterações, correções e reabertura têm histórico, totais recalculados e controle de concorrência.
- Valor efetivamente recebido não desaparece se pedido pago for editado ou cancelado.
- Com controle de acesso entregue, usuário não contorna regras via API e sessões revogadas deixam de funcionar.
- Instâncias isoladas, deploy reproduzível e recuperação individual testada; manager responsivo em espanhol no piloto.

## 7. Decisões e pendências

Confirmado: Single-tenant, Cloudflare, gestão comum e sites personalizados, Better Auth futuro, três níveis, regras especiais de edição/reabertura/cadastro retroativo, produtos sem variantes e pagamento simples. Proposto: stack TypeScript, D1/R2, conta Cloudflare centralizada, múltiplas sessões independentes, recuperação manual segura, política de divergência financeira e permissões detalhadas. Pendentes: implementação e prova de compatibilidade Better Auth/D1, política de prazo de pagamento, cancelamento/estorno e relatórios históricos detalhados; análise do site adiada. Não houve mudanças nos repositórios ou provisionamento real.
