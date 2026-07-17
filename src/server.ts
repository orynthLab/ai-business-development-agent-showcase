// The integration seam future modules attach routes to. n8n workflows
// call these routes over HTTP rather than embedding business logic inside
// n8n itself — see README.md, "Why an HTTP server", for the rationale.
// `POST /run-pipeline` (Phase 12) is the production composition root:
// it runs the entire daily workflow in order and can be triggered either
// by an OS-level scheduler (cron/Task Scheduler) or an n8n HTTP Request
// node — both integration patterns this single route supports equally.

import { readFileSync } from 'node:fs';
import { createServer as createHttpServer, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { AppConfig } from './config/schema';
import { logger } from './core/logger';
import { runDailyPipeline } from './pipeline/dailyPipeline';
import { buildPipelineDependencies } from './pipeline/dependencies';
import type { PipelineDependencies } from './pipeline/dependencies';

const DASHBOARD_HTML_PATH = join(__dirname, '..', 'public', 'dashboard.html');

/** The subset of `CompanyRecord` the demo dashboard needs — not the full 36-column CRM row. */
interface DashboardCompany {
  companyName: string;
  website: string;
  country: string;
  industry: string;
  status: string;
  emailStatus: string;
  bestMatchingService: string;
  decisionMaker: string;
  businessEmail: string;
}

export interface CreateServerOptions {
  /** Overridable for tests — the real default connects to the actual Google Sheet, Gmail, AI provider, and Telegram. */
  buildDependencies?: (config: AppConfig) => Promise<PipelineDependencies>;
}

async function handleRunPipeline(config: AppConfig, buildDependencies: (config: AppConfig) => Promise<PipelineDependencies>, res: ServerResponse): Promise<void> {
  try {
    const deps = await buildDependencies(config);
    const result = await runDailyPipeline(config, deps);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(result));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Run Pipeline Failed', { message });
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Pipeline run failed', message }));
  }
}

async function handleApiStats(config: AppConfig, buildDependencies: (config: AppConfig) => Promise<PipelineDependencies>, res: ServerResponse): Promise<void> {
  try {
    const deps = await buildDependencies(config);
    const companies = await deps.upsertService.listAll();
    const byStatus: Record<string, number> = {};
    for (const company of companies) {
      byStatus[company.status] = (byStatus[company.status] ?? 0) + 1;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ total: companies.length, byStatus }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Fetch Stats Failed', { message });
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Could not load stats', message }));
  }
}

async function handleApiCompanies(config: AppConfig, buildDependencies: (config: AppConfig) => Promise<PipelineDependencies>, res: ServerResponse): Promise<void> {
  try {
    const deps = await buildDependencies(config);
    const companies = await deps.upsertService.listAll();
    const simplified: DashboardCompany[] = companies.map((c) => ({
      companyName: c.companyName,
      website: c.website,
      country: c.country,
      industry: c.industry,
      status: c.status,
      emailStatus: c.emailStatus,
      bestMatchingService: c.bestMatchingService,
      decisionMaker: c.decisionMaker,
      businessEmail: c.businessEmail,
    }));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(simplified));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Fetch Companies Failed', { message });
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Could not load companies', message }));
  }
}

function handleDashboardPage(res: ServerResponse): void {
  try {
    const html = readFileSync(DASHBOARD_HTML_PATH, 'utf-8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Dashboard Page Load Failed', { message });
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('Dashboard page could not be loaded.');
  }
}

export function createServer(config: AppConfig, options: CreateServerOptions = {}): Server {
  const buildDependencies = options.buildDependencies ?? buildPipelineDependencies;

  return createHttpServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }

    if (req.method === 'POST' && req.url === '/run-pipeline') {
      void handleRunPipeline(config, buildDependencies, res);
      return;
    }

    if (req.method === 'GET' && req.url === '/api/stats') {
      void handleApiStats(config, buildDependencies, res);
      return;
    }

    if (req.method === 'GET' && req.url === '/api/companies') {
      void handleApiCompanies(config, buildDependencies, res);
      return;
    }

    if (req.method === 'GET' && req.url === '/dashboard') {
      handleDashboardPage(res);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not Found' }));
  });
}
