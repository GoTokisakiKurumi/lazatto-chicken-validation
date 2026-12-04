const pendingDeletes = new Set();

export async function confirmAndDeleteHistoryRecord(record, {
  confirm,
  deleteRecord,
  onConfirmed = () => {},
  onSuccess = () => {},
  onError = () => {}
}) {
  const id = record?.id;
  if (typeof id !== 'string' || !id) return { status: 'invalid-id' };
  if (pendingDeletes.has(id)) return { status: 'pending' };

  pendingDeletes.add(id);
  try {
    if (!confirm(record)) return { status: 'cancelled' };
    onConfirmed();
    const response = await deleteRecord(id);
    onSuccess(response);
    return { status: 'deleted', response };
  } catch (error) {
    onError(error);
    return { status: 'error', error };
  } finally {
    pendingDeletes.delete(id);
  }
}
