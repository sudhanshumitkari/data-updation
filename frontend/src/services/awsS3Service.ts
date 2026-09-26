import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import type { PaperOrder, PaperTradingAccount } from '../types/trading';

const ACCESS_KEY_ID = (import.meta as any).env?.VITE_AWS_ACCESS_KEY_ID || 'AKIAT7JJURFLVR6RB54G';
const SECRET_ACCESS_KEY = (import.meta as any).env?.VITE_AWS_SECRET_ACCESS_KEY || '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';
const REGION = (import.meta as any).env?.VITE_AWS_REGION || 'ap-south-1';
const BUCKET = (import.meta as any).env?.VITE_AWS_S3_BUCKET || 'paper-trading-app';

class AwsS3Service {
  private client: S3Client | null = null;
  private isConfigured: boolean = false;

  constructor() {
    if (ACCESS_KEY_ID && SECRET_ACCESS_KEY && BUCKET) {
      try {
        this.client = new S3Client({
          region: REGION,
          credentials: {
            accessKeyId: ACCESS_KEY_ID,
            secretAccessKey: SECRET_ACCESS_KEY,
          },
        });
        this.isConfigured = true;
      } catch (err) {
        console.warn('Could not initialize AWS S3 client in browser:', err);
      }
    }
  }

  public isAvailable(): boolean {
    return this.isConfigured && this.client !== null;
  }

  public async saveOrdersToS3(orders: PaperOrder[]): Promise<boolean> {
    if (!this.client) return false;
    try {
      const command = new PutObjectCommand({
        Bucket: BUCKET,
        Key: 'orders/global_orders.json',
        Body: JSON.stringify(orders, null, 2),
        ContentType: 'application/json',
      });
      await this.client.send(command);
      return true;
    } catch (err) {
      console.warn('Failed to upload orders to AWS S3:', err);
      return false;
    }
  }

  public async fetchOrdersFromS3(): Promise<PaperOrder[]> {
    if (!this.client) return [];
    try {
      const command = new GetObjectCommand({
        Bucket: BUCKET,
        Key: 'orders/global_orders.json',
      });
      const response = await this.client.send(command);
      if (!response.Body) return [];
      const text = await response.Body.transformToString();
      return JSON.parse(text) as PaperOrder[];
    } catch (err: any) {
      if (err.name !== 'NoSuchKey') {
        console.warn('Failed to load orders from AWS S3:', err);
      }
      return [];
    }
  }

  public async saveAccountToS3(email: string, account: PaperTradingAccount): Promise<boolean> {
    if (!this.client || !email) return false;
    try {
      const cleanEmail = email.toLowerCase().replace(/[^a-z0-9]/g, '_');
      const command = new PutObjectCommand({
        Bucket: BUCKET,
        Key: `accounts/${cleanEmail}.json`,
        Body: JSON.stringify(account, null, 2),
        ContentType: 'application/json',
      });
      await this.client.send(command);
      return true;
    } catch (err) {
      console.warn(`Failed to sync account for ${email} to S3:`, err);
      return false;
    }
  }

  public async fetchAccountFromS3(email: string): Promise<PaperTradingAccount | null> {
    if (!this.client || !email) return null;
    try {
      const cleanEmail = email.toLowerCase().replace(/[^a-z0-9]/g, '_');
      const command = new GetObjectCommand({
        Bucket: BUCKET,
        Key: `accounts/${cleanEmail}.json`,
      });
      const response = await this.client.send(command);
      if (!response.Body) return null;
      const text = await response.Body.transformToString();
      return JSON.parse(text) as PaperTradingAccount;
    } catch (err: any) {
      if (err.name !== 'NoSuchKey') {
        console.warn(`Failed to load account for ${email} from S3:`, err);
      }
      return null;
    }
  }
}

export const s3Service = new AwsS3Service();
export const awsS3Service = s3Service;
