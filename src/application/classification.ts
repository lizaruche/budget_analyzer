import type { ModelRepository } from '../adapters/repository';
import type { Transaction, TransactionClassification, TransferLink } from '../domain/models';
import { isTransferDescription, transferCandidates } from '../domain/transfers';

export class ClassificationService {
  constructor(private readonly repository: ModelRepository, private readonly ids: () => string = crypto.randomUUID.bind(crypto)) {}

  get db() {
    return this.repository.db;
  }

  async updateClassification(transactionId: string, classification: TransactionClassification): Promise<void> {
    const transaction = await this.db.transactions.get(transactionId);
    if (!transaction) throw new Error('TRANSACTION_NOT_FOUND');
    await this.db.transactions.put({ ...transaction, classification: { ...classification, updatedBy: 'user' } });
    await this.repository.incrementRevision();
  }

  async detectTransfers(): Promise<TransferLink[]> {
    const transactions = await this.db.transactions.toArray();
    const rows = await Promise.all(transactions.map(async (transaction) => ({
      transaction,
      version: (await this.db.transactionVersions.get(transaction.currentVersionId))!,
    })));
    const candidates = transferCandidates(rows);
    const links: TransferLink[] = [];
    for (const candidate of candidates) {
      const outgoingMatches = candidates.filter((item) => item.outgoingTransactionId === candidate.outgoingTransactionId);
      const incomingMatches = candidates.filter((item) => item.incomingTransactionId === candidate.incomingTransactionId);
      const status = outgoingMatches.length === 1 && incomingMatches.length === 1 ? 'confirmed' : 'suggested';
      const existing = await this.db.transferLinks.where('outgoingTransactionId').equals(candidate.outgoingTransactionId)
        .and((link) => link.incomingTransactionId === candidate.incomingTransactionId).first();
      if (!existing) {
        const link: TransferLink = { id: this.ids(), ...candidate, status };
        await this.db.transferLinks.add(link);
        links.push(link);
      }
    }
    for (const row of rows) {
      if (isTransferDescription(row.version.description) && row.transaction.classification.updatedBy === 'rule') {
        await this.db.transactions.put({
          ...row.transaction,
          classification: { ...row.transaction.classification, flow: 'transfer' },
        });
      }
    }
    await this.repository.incrementRevision();
    return links;
  }

  async confirmTransferLink(id: string): Promise<void> {
    const link = await this.db.transferLinks.get(id);
    if (!link) throw new Error('TRANSFER_LINK_NOT_FOUND');
    await this.db.transferLinks.put({ ...link, status: 'confirmed' });
  }

  async unmatchedTransfers(): Promise<Transaction[]> {
    const [transactions, links] = await Promise.all([this.db.transactions.toArray(), this.db.transferLinks.toArray()]);
    const linked = new Set(links.flatMap((link) => [link.outgoingTransactionId, link.incomingTransactionId]));
    return transactions.filter((transaction) => transaction.classification.flow === 'transfer' && !linked.has(transaction.id));
  }
}
