import type { ProtoField, ReadVarintOptions } from "./protobuf.types.ts";

const decoder = new TextDecoder();

/** Read a base-128 varint at `offset`; returns the value and the offset after it. */
function readVarint({ bytes, offset }: ReadVarintOptions): [bigint, number] {
  let value = 0n;
  let shift = 0n;
  let position = offset;
  for (;;) {
    if (position >= bytes.length || shift > 63n) {
      throw new Error("protobuf: truncated or oversized varint");
    }
    const byte = bytes[position++];
    value |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return [value, position];
    }
    shift += 7n;
  }
}

/**
 * The fields of one protobuf message, in order. Only what GTFS-Realtime alerts
 * use is decoded (varints and length-delimited fields); fixed-width fields are
 * skipped, and any other wire type is an error. Small on purpose: no protobuf
 * library for a handful of messages.
 */
export function readFields(bytes: Uint8Array): ProtoField[] {
  const fields: ProtoField[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const [key, afterKey] = readVarint({ bytes, offset });
    const field = Number(key >> 3n);
    const wireType = Number(key & 7n);
    offset = afterKey;
    if (wireType === 0) {
      const [varint, after] = readVarint({ bytes, offset });
      fields.push({ field, varint });
      offset = after;
    } else if (wireType === 2) {
      const [length, after] = readVarint({ bytes, offset });
      const end = after + Number(length);
      if (end > bytes.length) {
        throw new Error("protobuf: field runs past the end of the message");
      }
      fields.push({ field, bytes: bytes.subarray(after, end) });
      offset = end;
    } else if (wireType === 1) {
      offset += 8;
    } else if (wireType === 5) {
      offset += 4;
    } else {
      throw new Error(`protobuf: unsupported wire type ${wireType}`);
    }
  }
  if (offset !== bytes.length) {
    throw new Error("protobuf: message ends mid-field");
  }
  return fields;
}

/** A length-delimited field as UTF-8 text. */
export function fieldText(field: ProtoField): string | undefined {
  return field.bytes ? decoder.decode(field.bytes) : undefined;
}
