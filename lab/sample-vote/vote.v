// A receiver captures N consecutive samples about the middle of one UART bit.
// N must be odd and >= 3. The input register and serial clock are out of scope.
module vote_count #(parameter N = 5) (input wire [N-1:0] samples, output wire bit_out);
    integer i;
    reg [$clog2(N+1)-1:0] ones;
    always @* begin
        ones = 0;
        for (i = 0; i < N; i = i + 1)
            ones = ones + samples[i];
    end
    assign bit_out = (ones >= (N/2 + 1));
endmodule

module vote_threshold #(parameter N = 5) (input wire [N-1:0] samples, output wire bit_out);
    localparam K = N/2 + 1;
    integer i;
    reg [K:0] seen;
    // After i iterations, seen[j] says "at least j of the i samples were high".
    // A high sample promotes each true threshold by one. Bit 0 stays set.
    always @* begin
        seen = 1;
        for (i = 0; i < N; i = i + 1)
            seen = seen | ((seen << 1) & {(K+1){samples[i]}});
    end
    assign bit_out = seen[K];
endmodule
