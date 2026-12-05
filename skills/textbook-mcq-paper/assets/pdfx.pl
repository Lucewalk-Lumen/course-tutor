#!/usr/bin/perl
# pdfx.pl — 无 poppler/pdftotext 时，用 perl 提取文本型PDF中文正文
# 用法: perl pdfx.pl <file.pdf> <fromPage> <toPage>
# 原理: 解压 FlateDecode 流；解析各字体 ToUnicode CMap(bfchar/bfrange)；
#       遍历页面内容流，按 Tf 追踪当前字体，把 Identity-H 的 2字节CID 映射为 Unicode。
# 注意: 内嵌方框/图注等无 ToUnicode 的字体会输出 U+FFFD(乱码)，正文一般清晰可用。
use strict; use warnings;
use Compress::Zlib;

my $pdf = $ARGV[0];
my $want_from = $ARGV[1] // 1;   # page start (1-based, in object-number order)
my $want_to   = $ARGV[2] // 999;

open(my $fh, '<:raw', $pdf) or die "open: $!";
my $data = do { local $/; <$fh> }; close $fh;

# ---- collect objects: num -> {pre=>dictPart, stream=>rawBytes|undef} ----
my %obj;
while ($data =~ /(\d+)\s+0\s+obj(.*?)endobj/gs) {
    my ($num, $body) = ($1, $2);
    my $rec = { stream => undef };
    if ($body =~ /(.*?)stream\r?\n(.*?)\r?\nendstream/s) {
        $rec->{pre} = $1; $rec->{stream} = $2;
    } else { $rec->{pre} = $body; }
    $obj{$num} = $rec;
}

sub inflate { my ($raw)=@_; return undef unless defined $raw; return Compress::Zlib::uncompress($raw); }
sub getstream {
    my ($num)=@_; my $rec=$obj{$num} or return undef; return undef unless defined $rec->{stream};
    my $pre=$rec->{pre}//'';
    return $pre =~ /FlateDecode/ ? inflate($rec->{stream}) : $rec->{stream};
}

sub hexdst { my ($h)=@_; my $s=''; for(my $i=0;$i+4<=length($h);$i+=4){ my $u=hex(substr($h,$i,4)); $s.=pack('U*',$u) if $u>0; } return $s; }
sub parse_cmap {
    my ($txt)=@_; my %m;
    while ($txt =~ /beginbfchar(.*?)endbfchar/gs) { my $blk=$1;
        while ($blk =~ /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g) { $m{hex($1)}=hexdst($2); } }
    while ($txt =~ /beginbfrange(.*?)endbfrange/gs) { my $blk=$1;
        while ($blk =~ /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<([0-9A-Fa-f]+)>|\[(.*?)\])/gs) {
            my ($lo,$hi)=(hex($1),hex($2));
            if (defined $4) { my $base=hex($4); for my $c ($lo..$hi){ my $u=$base+($c-$lo); $m{$c}=pack('U*',$u) if $u<0x110000; } }
            elsif (defined $5) { my $arr=$5; my @d; while($arr=~/<([0-9A-Fa-f]+)>/g){push @d,hexdst($1);} for my $i (0..$#d){ my $c=$lo+$i; $m{$c}=$d[$i]; last if $c>$hi; } }
        } }
    return \%m;
}

# ---- per-font ToUnicode ----
my %font_touni;
for my $num (keys %obj) {
    my $pre=$obj{$num}{pre}//'';
    next unless $pre =~ /\/Type\s*\/Font/ || $pre =~ /\/BaseFont/;
    if ($pre =~ /\/ToUnicode\s+(\d+)\s+0\s+R/) { my $ctxt=getstream($1); $font_touni{$num}=parse_cmap($ctxt) if defined $ctxt; }
}

my @pages = sort { $a <=> $b } grep { ($obj{$_}{pre}//'') =~ /\/Type\s*\/Page\b/ } keys %obj;

sub get_res_fonts { my ($pnum)=@_; my $pre=$obj{$pnum}{pre}//''; my %f;
    if ($pre =~ /\/Font\s*<<(.*?)>>/s) { my $x=$1; while($x=~/\/(\w+)\s+(\d+)\s+0\s+R/g){$f{$1}=$2;} } return \%f; }

sub decode_cid { my ($h,$cur)=@_; my $s=''; for(my $i=0;$i+4<=length($h);$i+=4){ my $g=hex(substr($h,$i,4)); $s.= ($cur && exists $cur->{$g}) ? $cur->{$g} : "\x{fffd}"; } return $s; }
sub decode_lit { my ($lit,$cur)=@_; $lit=~s/\\([nrtbf])/' '/ge; $lit=~s/\\([0-7]{1,3})/chr(oct($1))/ge; $lit=~s/\\(.)/$1/gs;
    if ($cur){ my $s=''; for my $ch (split //,$lit){ $s.= exists $cur->{ord($ch)} ? $cur->{ord($ch)} : $ch; } return $s; } return $lit; }

sub content_text {
    my ($pnum)=@_; my $pre=$obj{$pnum}{pre}//''; my @c;
    if ($pre =~ /\/Contents\s+(\d+)\s+0\s+R/) { push @c,$1; }
    elsif ($pre =~ /\/Contents\s*\[(.*?)\]/s) { my $a=$1; while($a=~/(\d+)\s+0\s+R/g){push @c,$1;} }
    my $content=''; for my $x (@c){ my $t=getstream($x); $content.=$t if defined $t; }
    return '' unless length $content;
    my $fonts=get_res_fonts($pnum); my $cur; my $out='';
    while ($content =~ /(?:\/(\w+)\s+[\d.]+\s+Tf)|(?:<(?<hex>[0-9A-Fa-f\s]+)>\s*Tj)|(?:\((?<lit>(?:\\.|[^\\()])*)\)\s*Tj)|(?:\[(?<arr>.*?)\]\s*TJ)/gs) {
        if (defined $1) { my $fo=$fonts->{$1}; $cur=($fo && $font_touni{$fo})?$font_touni{$fo}:undef; next; }
        if (defined $+{hex}) { my $h=$+{hex}; $h=~s/\s+//g; $out.=decode_cid($h,$cur); }
        elsif (defined $+{lit}) { $out.=decode_lit($+{lit},$cur); }
        elsif (defined $+{arr}) { my $a=$+{arr}; while($a=~/<([0-9A-Fa-f\s]+)>|\(((?:\\.|[^\\()])*)\)/gs){ if(defined $1){my $h=$1;$h=~s/\s+//g;$out.=decode_cid($h,$cur);} else {$out.=decode_lit($2,$cur);} } }
    }
    return $out;
}

binmode(STDOUT, ':encoding(UTF-8)');
my $i=0;
for my $p (@pages) { $i++; next if $i<$want_from; last if $i>$want_to;
    print "\n===== PDFPAGE $i (obj $p) =====\n", content_text($p), "\n"; }
