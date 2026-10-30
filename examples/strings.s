###########
# Strings #
###########
# Computes the length of a NUL-terminated string and reverses it in place.

.globl __start

.data
text: .asciz "RISC-V"

.rodata
len_msg: .asciz "Length: "
rev_msg: .asciz "Reversed: "

.text
__start:
  la a0, text
  call strlen
  mv s0, a0         # s0 = length

  li a0, 4
  la a1, len_msg
  ecall
  li a0, 1
  mv a1, s0
  ecall
  li a0, 11
  li a1, '\n'
  ecall

  la a0, text
  mv a1, s0
  call reverse

  li a0, 4
  la a1, rev_msg
  ecall
  li a0, 4
  la a1, text
  ecall
  li a0, 11
  li a1, '\n'
  ecall

  li a0, 10
  ecall

# int strlen(const char *s)
strlen:
  mv t0, a0
strlen_loop:
  lbu t1, 0(t0)
  beqz t1, strlen_done
  addi t0, t0, 1
  j strlen_loop
strlen_done:
  sub a0, t0, a0
  ret

# void reverse(char *s, int n): swap s[i] and s[n-1-i] from both ends
reverse:
  add t1, a0, a1
  addi t1, t1, -1   # t1 = &s[n-1]
  mv t0, a0         # t0 = &s[0]
reverse_loop:
  bge t0, t1, reverse_done
  lbu t2, 0(t0)
  lbu t3, 0(t1)
  sb t3, 0(t0)
  sb t2, 0(t1)
  addi t0, t0, 1
  addi t1, t1, -1
  j reverse_loop
reverse_done:
  ret
