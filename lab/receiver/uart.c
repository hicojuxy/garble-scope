/* Reference receiver for the ideal, single-sample model in sim.js.
 * Read one wire trace as 0/1 characters from stdin. No TX frame metadata.
 * Sample times are integer ticks; a bit boundary belongs to the NEW bit.
 */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

enum { MAX_BITS = 65536, MAX_BAUD = 100000000 };

static unsigned rate(const char *s) {
    unsigned value = 0;
    for (; *s; ++s) {
        if (*s < '0' || *s > '9') return 0;
        value = value * 10u + (unsigned)(*s - '0');
        if (value > MAX_BAUD) return 0;
    }
    return value;
}

static unsigned level(const char *wire, size_t size, uint64_t index) {
    return index < size ? (unsigned)(wire[index] - '0') : 1u;
}

static void receive(const char *wire, size_t size, unsigned tx, unsigned rx, char mode) {
    /* Each TX bit lasts 2*rx ticks, each RX half-bit lasts tx ticks.
     * With the input limits, all sample timestamps fit in uint64_t. */
    const uint64_t bit = 2ull * rx;
    const uint64_t half = tx;
    const unsigned stop = mode == 'N' ? 9u : 10u;
    uint64_t ready = 0;

    for (size_t i = 1; i < size; ++i) {
        const uint64_t edge = i * bit;
        if (edge < ready || wire[i - 1] != '1' || wire[i] != '0') continue;
        if (level(wire, size, (edge + half) / bit) != 0) continue;

        unsigned byte = 0, parity = (mode == 'O'), parity_error = 0;
        for (unsigned j = 1; j <= stop; ++j) {
            const uint64_t time = edge + (2u * j + 1u) * half;
            const unsigned value = level(wire, size, time / bit);
            if (j <= 8) {
                byte |= value << (j - 1);
                parity ^= value;
            } else if (j < stop) {
                parity_error = parity ^ value;
            } else {
                /* CSV: edge, byte, framing_error, parity_error, stop_index */
                printf("%zu,%u,%u,%u,%llu\n", i, byte, 1u - value, parity_error,
                       (unsigned long long)(time / bit));
                ready = time;
            }
        }
    }
}

int main(int argc, char **argv) {
    const unsigned tx = argc == 4 ? rate(argv[1]) : 0;
    const unsigned rx = argc == 4 ? rate(argv[2]) : 0;
    if (!tx || !rx || strlen(argv[3]) != 1 || !strchr("NEO", argv[3][0])) {
        fputs("usage: uart TX_BAUD RX_BAUD N|E|O < wire.txt\n", stderr);
        return 2;
    }
    static char wire[MAX_BITS];
    size_t n = 0;
    int c;
    while ((c = getchar()) != EOF) {
        if (c == '\r' || c == '\n' || c == ' ' || c == '\t') continue;
        if ((c != '0' && c != '1') || n == MAX_BITS) {
            fputs("expected 1 to 65536 bits, with optional ASCII whitespace\n", stderr);
            return 2;
        }
        wire[n++] = (char)c;
    }
    if (ferror(stdin) || !n) {
        fputs("missing or unreadable bit stream\n", stderr);
        return 2;
    }
    receive(wire, n, tx, rx, argv[3][0]);
    return fflush(stdout) == EOF || ferror(stdout) ? EXIT_FAILURE : EXIT_SUCCESS;
}
