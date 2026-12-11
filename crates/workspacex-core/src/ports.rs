use std::io;
use std::net::TcpListener;

/// Reserve an available ephemeral TCP port on 127.0.0.1.
pub fn allocate_loopback_port() -> io::Result<u16> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    Ok(listener.local_addr()?.port())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allocates_non_zero_loopback_port() {
        let port = allocate_loopback_port().expect("should bind loopback port");
        assert!(port > 0);
    }
}
