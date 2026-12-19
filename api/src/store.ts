import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  QueryCommand,
  TransactGetCommand,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";
export type Row = Record<string, any>;
export type Rows = Record<string, Row>;
export type Action = {
  sk: string;
  guard?: Row;
  put?: Row;
  remove?: boolean;
  absent?: boolean;
};
export interface Store {
  read(keys: string[]): Promise<Rows>;
  list(prefix: string): Promise<Rows>;
  commit(actions: Action[]): Promise<void>;
}
export function env(k: string) {
  const v = process.env[k];
  if (!v) throw Error("Missing " + k);
  return v;
}
export class Dynamo implements Store {
  table = env("TABLE_NAME");
  pk = "NET#" + env("RUN_ID");
  db = DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 1 }), {
    marshallOptions: { removeUndefinedValues: true },
  });
  async read(keys: string[]) {
    const ids = [...new Set(keys)];
    if (!ids.length) return {};
    const data = await this.db.send(
      new TransactGetCommand({
        TransactItems: ids.map((SK) => ({
          Get: { TableName: this.table, Key: { PK: this.pk, SK } },
        })),
      }),
    );
    return this.unpack(
      data.Responses?.flatMap((x) => (x.Item ? [x.Item] : [])) ?? [],
    );
  }
  unpack(items: Row[]): Rows {
    return Object.fromEntries(items.map(({ PK, SK, ...value }) => [SK, value]));
  }
  async list(prefix: string) {
    let cursor,
      rows: Rows = {};
    do {
      const page: import("@aws-sdk/lib-dynamodb").QueryCommandOutput =
        await this.db.send(
          new QueryCommand({
            TableName: this.table,
            KeyConditionExpression: "PK = :p AND begins_with(SK,:s)",
            ExpressionAttributeValues: { ":p": this.pk, ":s": prefix },
            ConsistentRead: true,
            Limit: 80,
            ExclusiveStartKey: cursor,
          }),
        );
      Object.assign(rows, this.unpack(page.Items ?? []));
      cursor = page.LastEvaluatedKey;
    } while (cursor);
    return rows;
  }
  async commit(actions: Action[]) {
    if (new Set(actions.map((a) => a.sk)).size !== actions.length)
      throw Error("Duplicate item");
    const TransactItems: TransactWriteCommandInput["TransactItems"] =
      actions.map(({ sk, guard = {}, put, remove, absent }) => {
        const Key = { PK: this.pk, SK: sk };
        const fields = Object.keys(guard);
        if (!absent && !fields.length) throw Error("Missing guard");
        const cond = absent
          ? { ConditionExpression: "attribute_not_exists(SK)" }
          : {
              ConditionExpression: fields
                .map((_, i) => "#n" + i + " = :v" + i)
                .join(" AND "),
              ExpressionAttributeNames: Object.fromEntries(
                fields.map((k, i) => ["#n" + i, k]),
              ),
              ExpressionAttributeValues: Object.fromEntries(
                fields.map((k, i) => [":v" + i, guard[k]]),
              ),
            };
        const base = { TableName: this.table, ...cond };
        if (put) return { Put: { ...base, Item: { ...put, ...Key } } };
        if (remove) return { Delete: { ...base, Key } };
        return { ConditionCheck: { ...base, Key } };
      });
    await this.db.send(new TransactWriteCommand({ TransactItems }));
  }
}
