from botocore.exceptions import ClientError


class DynamoStore:
    def __init__(self, table):
        self._table = table

    def get(self, pk: str, sk: str) -> dict | None:
        return self._table.get_item(Key={"pk": pk, "sk": sk}, ConsistentRead=True).get("Item")

    def put(self, item: dict) -> None:
        self._table.put_item(Item=item)

    def delete(self, pk: str, sk: str) -> None:
        self._table.delete_item(Key={"pk": pk, "sk": sk})

    def increment(self, pk: str, sk: str, ttl: int) -> int:
        response = self._table.update_item(
            Key={"pk": pk, "sk": sk},
            UpdateExpression="ADD #count :one SET #ttl = :ttl",
            ExpressionAttributeNames={"#count": "count", "#ttl": "ttl"},
            ExpressionAttributeValues={":one": 1, ":ttl": ttl},
            ReturnValues="UPDATED_NEW",
        )
        return int(response["Attributes"]["count"])

    def claim(self, pk: str, sk: str, now: int, seconds: int) -> bool:
        try:
            self._table.put_item(
                Item={"pk": pk, "sk": sk, "until": now + seconds, "ttl": now + 3600},
                ConditionExpression="attribute_not_exists(pk) OR #until <= :now",
                ExpressionAttributeNames={"#until": "until"},
                ExpressionAttributeValues={":now": now},
            )
        except ClientError as error:
            if error.response["Error"]["Code"] == "ConditionalCheckFailedException":
                return False
            raise
        return True
