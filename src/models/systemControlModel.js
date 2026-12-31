/**
 * SystemControlModel — fachada do controle de sistema.
 *
 * A implementação foi dividida por domínio em src/models/systemControl/*.
 * Cada módulo exporta uma classe que estende a anterior; este arquivo apenas
 * fecha a cadeia de herança mantendo o nome público do model.
 *
 *   BrowserMethods → MediaMethods → FileAccessMethods →
 *   PowerShortcutMethods → WifiQrMethods → WindowClockMethods →
 *   NetworkMethods → SystemControlModel
 */
import NetworkMethods from './systemControl/networkMethods.js';

export class SystemControlModel extends NetworkMethods {}
