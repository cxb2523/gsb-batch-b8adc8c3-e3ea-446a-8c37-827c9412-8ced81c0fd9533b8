/**
 * Cordon engine entry — domain modules, registries, boot.
 */
import { boot } from './boot';
import './registry';
import { log } from './core/log';
boot().catch((err: unknown): void => {
  log.error('[cordon] boot failed', err);
});
