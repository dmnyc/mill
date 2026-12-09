use thiserror::Error;

#[derive(Debug, Error)]
pub enum CodecError {
    #[error("unexpected end of input")]
    UnexpectedEof,
    #[error("non-canonical varint encoding")]
    NonCanonicalVarint,
    #[error("varint overflow")]
    VarintOverflow,
    #[error("trailing bytes after decode: {0}")]
    TrailingBytes(usize),
    #[error("value out of bounds: {0}")]
    OutOfBounds(String),
}

pub type CodecResult<T> = Result<T, CodecError>;

/// Deterministic binary encoder matching Scruple consensus serialization.
#[derive(Debug, Default)]
pub struct Encoder {
    buf: Vec<u8>,
}

impl Encoder {
    pub fn with_capacity(cap: usize) -> Self {
        Self {
            buf: Vec::with_capacity(cap),
        }
    }

    pub fn into_bytes(self) -> Vec<u8> {
        self.buf
    }

    pub fn as_slice(&self) -> &[u8] {
        &self.buf
    }

    pub fn write_u8(&mut self, v: u8) {
        self.buf.push(v);
    }

    pub fn write_bytes(&mut self, bytes: &[u8]) {
        self.buf.extend_from_slice(bytes);
    }

    /// Canonical unsigned LEB128 varint.
    pub fn write_varint(&mut self, mut v: u64) {
        loop {
            let mut byte = (v & 0x7f) as u8;
            v >>= 7;
            if v != 0 {
                byte |= 0x80;
            }
            self.buf.push(byte);
            if v == 0 {
                break;
            }
        }
    }
}

/// Strict canonical binary decoder (rejects non-minimal varints and out-of-bounds slices).
pub struct Decoder<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Decoder<'a> {
    pub fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }

    pub fn remaining(&self) -> usize {
        self.data.len().saturating_sub(self.pos)
    }

    pub fn ensure_eof(&self) -> CodecResult<()> {
        if self.remaining() == 0 {
            Ok(())
        } else {
            Err(CodecError::TrailingBytes(self.remaining()))
        }
    }

    pub fn read_u8(&mut self) -> CodecResult<u8> {
        if self.pos >= self.data.len() {
            return Err(CodecError::UnexpectedEof);
        }
        let v = self.data[self.pos];
        self.pos += 1;
        Ok(v)
    }

    pub fn read_exact(&mut self, len: usize) -> CodecResult<&'a [u8]> {
        if self.remaining() < len {
            return Err(CodecError::UnexpectedEof);
        }
        let slice = &self.data[self.pos..self.pos + len];
        self.pos += len;
        Ok(slice)
    }

    pub fn read_array<const N: usize>(&mut self) -> CodecResult<[u8; N]> {
        let slice = self.read_exact(N)?;
        Ok(slice.try_into().expect("exact length checked above"))
    }

    /// Reads canonical unsigned LEB128 varint (rejects overlong/non-minimal encodings).
    pub fn read_varint(&mut self) -> CodecResult<u64> {
        let mut result: u64 = 0;
        let mut shift: u32 = 0;
        loop {
            let byte = self.read_u8()?;
            let low = (byte & 0x7f) as u64;
            if shift > 0 && byte == 0 {
                return Err(CodecError::NonCanonicalVarint);
            }
            if shift == 63 && low > 1 {
                return Err(CodecError::VarintOverflow);
            }
            result |= low << shift;
            if (byte & 0x80) == 0 {
                return Ok(result);
            }
            shift += 7;
            if shift > 63 {
                return Err(CodecError::VarintOverflow);
            }
        }
    }

    pub fn read_varint_usize(&mut self, max: usize) -> CodecResult<usize> {
        let v = self.read_varint()?;
        if v > max as u64 {
            return Err(CodecError::OutOfBounds(format!("varint {v} > max {max}")));
        }
        Ok(v as usize)
    }
}
