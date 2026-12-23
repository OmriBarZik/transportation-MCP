/** One field of a protobuf message: a varint (ints, bools, enums) or length-delimited bytes (strings, messages). */
export type ProtoField = { field: number; varint?: bigint; bytes?: Uint8Array };

export type ReadVarintOptions = { bytes: Uint8Array; offset: number };
