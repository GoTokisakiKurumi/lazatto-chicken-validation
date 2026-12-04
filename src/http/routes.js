import { Router } from 'express';
import { getFilteredHistory, removeHistoryRecord } from '../storage/history.js';
import { HttpError } from './errors.js';
import { calculateClosingInput, getInitialClosing, getOnlineOrders, getSales, listMenuIdentifications, saveClosing, saveMenuIdentification, updateMenuIdentification } from './closingService.js';
import { validateClosingInput, validateDateShift, validateHistoryId, validateHistoryQuery, validateMenuIdentificationInput, validateMenuIdentificationUpdate, validateRefreshQuery } from './validation.js';

const success = (data) => ({ success: true, data });

export function createApiRouter() {
  const router = Router();

  router.get('/sales-summary', async (req, res) => {
    const { date, shift } = validateDateShift(req.query.date, req.query.shift);
    const refresh = validateRefreshQuery(req.query.refresh);
    const result = await getSales(date, shift, { apiClient: req.apiClient, refresh });
    res.json(success({ ...result.sales, source: result.source, status: 'AVAILABLE' }));
  });

  router.get('/online-orders', async (req, res) => {
    const { date, shift } = validateDateShift(req.query.date, req.query.shift);
    const refresh = validateRefreshQuery(req.query.refresh);
    res.json(success(await getOnlineOrders(date, shift, { apiClient: req.apiClient, refresh })));
  });

  router.get('/closings/initial', async (req, res) => {
    const { date, shift } = validateDateShift(req.query.date, req.query.shift);
    const refresh = validateRefreshQuery(req.query.refresh);
    res.json(success(await getInitialClosing(date, shift, { apiClient: req.apiClient, refresh })));
  });

  router.get('/menu-identifications', async (_req, res) => {
    res.json(success(await listMenuIdentifications()));
  });

  router.put('/menu-identifications/:menuCode', async (req, res) => {
    const input = validateMenuIdentificationUpdate(req.params.menuCode, req.body);
    res.json(success(await updateMenuIdentification(input.menuCode, input)));
  });

  router.post('/menu-identifications', async (req, res) => {
    const input = validateMenuIdentificationInput(req.body);
    res.status(201).json(success(await saveMenuIdentification(input, { apiClient: req.apiClient })));
  });

  router.post('/closings/calculate', async (req, res) => {
    const input = validateClosingInput(req.body);
    const result = await calculateClosingInput(input, { apiClient: req.apiClient });
    res.json(success({ date: input.date, shift: input.shift, ...result }));
  });

  router.post('/closings', async (req, res) => {
    const input = validateClosingInput(req.body);
    const record = await saveClosing(input, { apiClient: req.apiClient });
    res.status(201).json(success({ record }));
  });

  router.get('/history', async (req, res) => {
    const filters = validateHistoryQuery(req.query);
    res.json(success({ records: await getFilteredHistory(filters), limit: filters.limit }));
  });

  router.delete('/history/:id', async (req, res) => {
    const id = validateHistoryId(req.params.id);
    const result = await removeHistoryRecord(id);
    if (result.ambiguous) {
      throw new HttpError(409, 'AMBIGUOUS_HISTORY_ID', 'ID riwayat tidak unik; tidak ada record yang dihapus.');
    }
    if (!result.deleted) throw new HttpError(404, 'HISTORY_NOT_FOUND', 'Record riwayat tidak ditemukan.');
    res.json(success({ id, date: result.record.date, shift: result.record.shift }));
  });

  return router;
}
