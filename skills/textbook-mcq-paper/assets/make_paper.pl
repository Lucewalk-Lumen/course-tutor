#!/usr/bin/perl
# make_paper.pl — 选择题试卷生成器（一体化，v3）
# 用法: perl make_paper.pl --template <样式docx> --content <content.txt> --out <输出docx>
#          [--work <临时目录>] [--cols 8] [--sz 21] [--ansh 720] [--pairmax 20] [--n 16]
# 依赖: git-bash 的 unzip；perl 核心模块 IO::Compress::Zip / File::Find / File::Path / Compress::Zlib
#
# v3 说明（按用户最新要求固化）：
#   - 固定 16 道单项选择题 + 固定版式：不再“仿照参考练习的题目/题量”，--template 仅提供样式与页面设置。
#   - 答题卡：单栏；题号行高度不变，其下“填答案”空行高度 --ansh 默认 720（约 2 倍行高，即 v2 的 2/3）。
#   - 答题卡下方紧接着题目（continuous 分节，不另起一页）；答题卡 + 题目整体控制在 2 页内，超则用更小 --sz。
#   - 姓名/班级/日期行：line=720、lineRule=atLeast（约 36 磅），预留书写空间。
#   - 题目区：两栏；组合选择题题肢①②③④各占一行且顶格（不缩进）；选项按字数自动 pair(制表位等距)/line。
#   - 参考答案与解析：单栏，另起一页（不限页数）。
#   - 带图题：image= 指向本地 PNG/JPG 时尝试真正内嵌（自占一行）；失败自动降级为占位框+图注+链接。
#   - 页宽/页边距/页脚引用：从样式 docx 的原 sectPr 复用。
use strict; use warnings; use utf8;
use IO::Compress::Zip qw(:all);
use File::Find;
use File::Path qw(make_path);
use File::Basename qw(dirname);
use POSIX qw(ceil);
binmode(STDOUT, ':encoding(UTF-8)');

# ---------- args ----------
my (%A); my @ARGV2=@ARGV;
while(@ARGV2){ my $k=shift @ARGV2; if($k=~/^--(\w+)$/){ $A{$1}=shift @ARGV2; } }
my $template = $A{template} or die "need --template <docx>\n";
my $content  = $A{content}  or die "need --content <txt>\n";
my $out      = $A{out}      or die "need --out <docx>\n";
my $cols     = $A{cols}     // 8;                 # 答题卡每行列数（16题/8=2组）
my $SZ       = $A{sz}       // 21;                # 正文字号（半点，21=五号10.5pt）
my $ANSH     = $A{ansh}     // 720;               # 答题卡“填答案”空行的最小行高（twips；v2 的 2/3）
my $NTARGET  = $A{n}        // 16;                # 固定题量（默认 16 道单项选择题）
my $PAIRMAX  = $A{pairmax}  // 20;                # 选项半角宽度≤此值才允许 A B / C D 成对
my $work     = $A{work} // ($out . ".work.$$");   # 唯一临时目录，不删除旧目录（遵守删除保护策略）
$work =~ s{/$}{};

# ---------- 1) unzip template into work ----------
make_path($work) or die "make_path $work: $!";
system("unzip","-o","-q",$template,"-d",$work)==0 or die "unzip template failed\n";
my $srcdoc  = "$work/word/document.xml";
my $rels    = "$work/word/_rels/document.xml.rels";
my $ctypes  = "$work/[Content_Types].xml";
-f $srcdoc or die "template has no word/document.xml\n";

sub slurp{ my($p)=@_; open(my $fh,'<:raw',$p) or die "read $p: $!"; local $/; my $d=<$fh>; close $fh; $d; }
sub spit { my($p,$d)=@_; open(my $fh,'>:raw',$p) or die "write $p: $!"; print $fh $d; close $fh; }

my $fullorig = slurp($srcdoc);

# ---------- 2) prefix (namespaces up to <w:body>) ----------
my $prefix = ($fullorig =~ /^(.*?<w:body>)/s)[0];
$prefix or die "cannot find <w:body> in template document.xml\n";

# ---------- 2a) extract template base sectPr (page size / margins / footer / cols) ----------
my ($base_sect) = $fullorig =~ /(<w:sectPr\b[\s\S]*?<\/w:sectPr>)/g;
$base_sect //= '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1800" w:bottom="1440" w:left="1800" w:header="851" w:footer="992" w:gutter="0"/><w:cols w:space="425"/><w:docGrid w:type="lines" w:linePitch="312"/></w:sectPr>';

sub sect_getnum { my($re)=@_; return ($base_sect =~ /$re\s*=?\s*"?(\d+)"?/)[0]; }
my $pgW   = sect_getnum(qr/w:w/)      // 11906;
my $pgH   = sect_getnum(qr/w:h/)      // 16838;
# margins appear only inside <w:pgMar ...>
my ($pgMar) = $base_sect =~ /(<w:pgMar\b[^>]*>)/;
my %mar;
if($pgMar){ for my $k (qw(top right bottom left header footer gutter)){ $mar{$k}=$1 if $pgMar=~/\bw:\Q$k\E="(\d+)"/; } }
$mar{top}   //= 1440; $mar{bottom}//=1440; $mar{left}//=1800; $mar{right}//=1800;
my ($colspace) = ($base_sect =~ /<w:cols\b[^>]*\bw:space="(\d+)"/)[0] // 425;
my $linePitch  = ($base_sect =~ /w:linePitch="(\d+)"/)[0] // 312;

# 两栏下每栏可用宽度（twips）与制表位、图片最大宽
my $textW = $pgW - $mar{left} - $mar{right};
my $colW2 = int(($textW - $colspace)/2);          # 两栏时每栏文字宽
my $TABPOS= int($colW2/2);                        # pair 选项的制表位（栏宽中线）
my $IMGMAXTW=$colW2;                              # 内嵌图片最大宽（不超栏宽）
my $linesPerCol = int(($pgH-$mar{top}-$mar{bottom})/$linePitch) || 34;  # 每栏每页大致行数

# ---------- 2b) 确保根节点声明 wp/a/pic 命名空间（内嵌图片需要）----------
my $WP='http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
my $A_ = 'http://schemas.openxmlformats.org/drawingml/2006/main';
my $PIC='http://schemas.openxmlformats.org/drawingml/2006/picture';
if($prefix !~ /xmlns:wp=/){ $prefix =~ s/(<w:document\b)/$1 xmlns:wp="$WP"/; }
if($prefix !~ /xmlns:a=/ ){ $prefix =~ s/(<w:document\b)/$1 xmlns:a="$A_"/;  }
if($prefix !~ /xmlns:pic=/){ $prefix =~ s/(<w:document\b)/$1 xmlns:pic="$PIC"/; }

# ---------- 3) parse content.txt (handles CRLF/BOM) ----------
open(my $cf,'<:encoding(UTF-8)',$content) or die "open content: $!";
my @lines=<$cf>; close $cf; chomp @lines; s/\r$// for @lines; s/^\x{feff}// for @lines;
my ($TITLE,$SUBTITLE,$MING,$NAMELINE,@Q,$cur);
for my $ln (@lines){
  if($ln=~/^TITLE=(.*)$/){$TITLE=$1;next;}
  if($ln=~/^SUBTITLE=(.*)$/){$SUBTITLE=$1;next;}
  if($ln=~/^NAMELINE=(.*)$/){$NAMELINE=$1;next;}
  if($ln=~/^\@Q$/){$cur={};push @Q,$cur;next;}
  if($ln=~/^\@MING$/){$cur={ming=>1};push @Q,$cur;next;}
  next unless defined $cur;
  if($cur->{ming}){ $MING.= (defined $MING?" ":"").$ln; next; }
  if($ln=~/^stem=(.*)$/){$cur->{stem}.=$1;next;}
  if($ln=~/^mode=(.*)$/){$cur->{mode}=$1;next;}
  if($ln=~/^item=(.*)$/){push @{$cur->{items}},$1;next;}   # 组合题题肢，各占一行
  if($ln=~/^image=(.*)$/){$cur->{image}=$1;next;}
  if($ln=~/^imagecap=(.*)$/){$cur->{imagecap}=$1;next;}
  if($ln=~/^imagelink=(.*)$/){$cur->{imagelink}=$1;next;}
  if($ln=~/^[abcd]=/){   # 支持“四个选项各占一行”或“写在同一行(a=.. b=.. c=.. d=..)"两种写法
    for my $chunk (split(/\s+(?=[abcd]=)/, $ln)){
      if($chunk=~/^([abcd])=(.*)$/){ my $v=$2; $v=~s/\s+$//; $cur->{$1}=$v; }
    }
    next;
  }
  if($ln=~/^ans=(.*)$/){$cur->{ans}=$1;next;}
  if($ln=~/^know=(.*)$/){$cur->{know}=$1;next;}
  if($ln=~/^exp=(.*)$/){$cur->{exp}.=$1;next;}
}
my @IMGQ = grep { defined $_->{image} && length $_->{image} } @Q;
@Q = grep { !$_->{ming} } @Q;
my $N = scalar @Q;
my $BOXN = ($N > $NTARGET) ? $N : $NTARGET;   # 答题卡固定覆盖到 16（content 更多时取更多）
$NAMELINE //= '姓名：____________　　　　班级：____________　　　　日期：____________';   # 字段间四个全角空格（间距为默认两倍）
die "no questions parsed from content\n" unless $N;
die sprintf("HARD STOP: 版式固定为题量 %d，但 content 实际解析到 %d 题——请修正 content.txt 后重跑（答题卡按 %d 生成）。\n", $NTARGET, $N, $BOXN) if $N != $NTARGET;

# ---------- helpers ----------
sub esc { my $s=shift; $s='' unless defined $s; $s=~s/&/&amp;/g; $s=~s/</&lt;/g; $s=~s/>/&gt;/g; return $s; }
sub run_song { my($t)=@_; '<w:r><w:rPr><w:rFonts w:ascii="宋体" w:eastAsia="宋体" w:hAnsi="宋体"/><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/><w:lang w:eastAsia="zh-CN"/></w:rPr><w:t xml:space="preserve">'.esc($t).'</w:t></w:r>'; }
sub run_def  { my($t)=@_; '<w:r><w:rPr><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/><w:lang w:eastAsia="zh-CN"/></w:rPr><w:t xml:space="preserve">'.esc($t).'</w:t></w:r>'; }
sub run_bold { my($t)=@_; '<w:r><w:rPr><w:b/><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/><w:lang w:eastAsia="zh-CN"/></w:rPr><w:t xml:space="preserve">'.esc($t).'</w:t></w:r>'; }

# 段落属性（题目区/正文，行内紧凑）
my $PPR  = '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:rPr><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:pPr>';
my $PPRC = '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/><w:rPr><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:pPr>';
my $PPRI = '<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="340"/><w:rPr><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:pPr>';

sub para_song{my($t)=@_;'<w:p>'.$PPR.run_song($t).'</w:p>';}
sub para_def {my($t)=@_;'<w:p>'.$PPR.run_def($t).'</w:p>';}
sub para_item{my($t)=@_;'<w:p>'.$PPR.run_song($t).'</w:p>';}          # 组合题题肢：顶格、各占一行（不缩进）
sub para_bold{my($t)=@_;'<w:p>'.$PPR.run_bold($t).'</w:p>';}
sub para_center{my($t)=@_;'<w:p>'.$PPRC.run_def($t).'</w:p>';}
# 姓名/班级/日期行：给足上下书写空间（固定行带 line=720 atLeast ≈ 36 磅，约 1.3cm）
sub para_nameline{my($t)=@_;'<w:p><w:pPr><w:spacing w:after="0" w:line="720" w:lineRule="atLeast"/><w:jc w:val="center"/><w:rPr><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:pPr>'.run_def($t).'</w:p>';}
# 题间空行（一个小字号空段，视觉上“空 1 行”但不浪费版面）
sub para_gap{'<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:rPr><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr></w:pPr></w:p>';}
sub para_title{my($t)=@_;'<w:p><w:pPr><w:pStyle w:val="aa"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/><w:rPr><w:b/><w:bCs/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Noto Sans CJK SC" w:eastAsia="Noto Sans CJK SC" w:hAnsi="Noto Sans CJK SC"/><w:b/><w:bCs/><w:lang w:eastAsia="zh-CN"/></w:rPr><w:t xml:space="preserve">'.esc($t).'</w:t></w:r></w:p>';}
sub para_heading{my($t)=@_;'<w:p><w:pPr><w:pStyle w:val="aa"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Noto Sans CJK SC" w:eastAsia="Noto Sans CJK SC" w:hAnsi="Noto Sans CJK SC"/></w:rPr><w:t xml:space="preserve">'.esc($t).'</w:t></w:r></w:p>';}
sub para_subtitle{my($t)=@_;'<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:pPr><w:r><w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/><w:lang w:eastAsia="zh-CN"/></w:rPr><w:t xml:space="preserve">'.esc($t).'</w:t></w:r></w:p>';}

# pair：一行放两个选项，用制表位把第二项对齐到栏宽中线，A↔B 与 C↔D 间距一致
sub para_pair{
  my($l1,$t1,$l2,$t2)=@_;
  my $tabs='<w:tabs><w:tab w:val="'.$TABPOS.'" w:leader="none"/></w:tabs>';
  my $ppr='<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>'.$tabs.'<w:rPr><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:pPr>';
  return '<w:p>'.$ppr.run_song("$l1$t1").'<w:r><w:rPr><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/></w:rPr><w:tab/></w:r>'.run_song("$l2$t2").'</w:p>';
}

# 显示宽度（CJK/全角计 2 半角，ASCII 计 1）
sub disp_w { my $s=shift; $s='' unless defined $s; my $n=0; for my $ch (split //,$s){ my $o=ord($ch); $n += ($o>=0x2E80 || ($o>=0x3000 && $o<=0x30FF) || $o>=0xFF00) ? 2 : 1; } return $n; }

# ---------- 答题卡（单栏）----------
sub tc{my($txt)=@_;my $run=length($txt)?'<w:r><w:rPr><w:rFonts w:eastAsia="宋体" w:hAnsi="宋体" w:hint="eastAsia"/><w:lang w:eastAsia="zh-CN"/></w:rPr><w:t xml:space="preserve">'.esc($txt).'</w:t></w:r>':'';
  '<w:tc><w:tcPr><w:tcW w:w="1258" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/><w:rPr><w:rFonts w:eastAsia="宋体" w:hint="eastAsia"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:pPr>'.$run.'</w:p></w:tc>';}
sub answer_table{
  my $grid='<w:tblGrid>'.('<w:gridCol w:w="1258"/>' x $cols).'</w:tblGrid>';
  my $tbl='<w:tbl><w:tblPr><w:tblStyle w:val="aff1"/><w:tblW w:w="0" w:type="auto"/><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>'.$grid;
  for(my $s=1;$s<=$BOXN;$s+=$cols){
    my @nums=($s..(($s+$cols-1)<$BOXN?($s+$cols-1):$BOXN));
    my @cells=@nums; push @cells,('') x ($cols-scalar(@nums));
    # 题号行：高度不变
    $tbl.='<w:tr>'.join('',map{tc($_)} @cells).'</w:tr>';
    # 填答案的空行：最小行高 --ansh（默认 720，约 2 倍行高 = v2 的 2/3）
    $tbl.='<w:tr><w:trPr><w:trHeight w:val="'.$ANSH.'" w:hRule="atLeast"/></w:trPr>'.join('',map{tc('')} (1..$cols)).'</w:tr>';
  }
  $tbl.='</w:tbl>';
  return $tbl;   # 不再追加空段：答题卡之后直接接题目
}

# ---------- 分节符（sectPr 管辖其“之前”的内容）----------
sub mk_sect{
  my($num,$type)=@_;
  my $s=$base_sect;
  $s =~ s/<w:type\b[^>]*>//g;                                   # 去掉原有 type
  my $colxml='<w:cols w:num="'.$num.'" w:space="'.$colspace.'" w:equalWidth="1"/>';
  if($s =~ /<w:cols\b[^>]*\/>/){ $s =~ s/<w:cols\b[^>]*\/>/$colxml/; }
  else { $s =~ s/(<\/w:sectPr>)/$colxml$1/; }
  if($type && $type ne 'nextPage'){ $s =~ s/(<w:sectPr\b[^>]*>)/$1<w:type w:val="$type"\/>/; }
  return $s;
}
# 空段落，携带 sectPr —— 作为某节的结束边界
sub sect_para{ my($num,$type)=@_; '<w:p><w:pPr>'.mk_sect($num,$type).'</w:pPr></w:p>'; }

# ---------- 图片内嵌 / 降级占位 ----------
my $docpr_id = 1000; my $media_n = 0;
sub png_wh  { my($b)=@_; return unless substr($b,0,8) eq "\x89PNG\r\n\x1a\n"; my($w,$h)=unpack("N2",substr($b,16,8)); return ($w,$h); }
sub jpeg_wh { my($b)=@_; return unless substr($b,0,2) eq "\xFF\xD8"; my $len=length $b; my $p=2;
  while($p<$len-9){ last unless substr($b,$p,1) eq "\xFF"; my $m=ord(substr($b,$p+1,1));
    if($m==0xD8||$m==0xD9||($m>=0xD0&&$m<=0xD7)||$m==0x01){$p+=2;next;}
    my $seglen=unpack("n",substr($b,$p+2,2));
    if(($m>=0xC0&&$m<=0xCF)&&$m!=0xC4&&$m!=0xC8&&$m!=0xCC){ my $h=unpack("n",substr($b,$p+5,2)); my $w=unpack("n",substr($b,$p+7,2)); return ($w,$h); }
    $p += 2+$seglen; }
  return; }
sub ensure_ctype{ my($ext,$mime)=@_; return unless -f $ctypes; my $d=slurp($ctypes);
  if($d !~ /Extension="\Q$ext\E"/i){ $d =~ s/(<\/Types>)/<Default Extension="$ext" ContentType="$mime"\/>$1/; spit($ctypes,$d); } }

sub image_para{
  my($q)=@_;
  my $img=$q->{image}; my $cap=$q->{imagecap}//''; my $link=$q->{imagelink}//'';
  return '' unless defined $img && length $img;
  my $is_url = $img =~ m{^https?://}i;
  my $drawing = '';
  if(!$is_url && -f $img){
    $drawing = eval {
      my $bytes = slurp($img);
      my ($w,$h,$ext);
      if($bytes =~ /^\x89PNG/){ ($w,$h)=png_wh($bytes); $ext='png'; }
      elsif(substr($bytes,0,2) eq "\xFF\xD8"){ ($w,$h)=jpeg_wh($bytes); $ext = ($img=~/\.jpe?g$/i)? 'jpg':'jpg'; }
      else { die "unrecognized image format\n"; }
      die "no size\n" unless $w && $h;
      # 目标 EMU
      my $ncx=$w*9525; my $ncy=$h*9525; my $maxcx=$IMGMAXTW*635;
      my ($cx,$cy)=($ncx,$ncy);
      if($ncx>$maxcx){ my $r=$maxcx/$ncx; $cx=$maxcx; $cy=int($ncy*$r); }
      # 复制媒体
      make_path("$work/word/media");
      $media_n++; my $mname="image$media_n.$ext";
      spit("$work/word/media/$mname",$bytes);
      ensure_ctype($ext,$ext eq 'png'?'image/png':'image/jpeg');
      # 关系 ID
      my $rd = slurp($rels);
      my $maxid=0; while($rd=~/\bId="rId(\d+)"/g){ $maxid=$1 if $1>$maxid; }
      my $rid='rId'.($maxid+1);
      $rd =~ s/(<\/Relationships>)/<Relationship Id="$rid" Type="http:\/\/schemas.openxmlformats.org\/officeDocument\/2006\/relationships\/image" Target="media\/$mname"\/>$1/;
      spit($rels,$rd);
      my $id = ++$docpr_id;
      my $dpr = '<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">'
        .'<wp:extent cx="'.$cx.'" cy="'.$cy.'"/><wp:effectExtent l="0" t="0" r="0" b="0"/>'
        .'<wp:docPr id="'.$id.'" name="图'.$id.'"/>'
        .'<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="'.$A_.'" noChangeAspect="1"/></wp:cNvGraphicFramePr>'
        .'<a:graphic xmlns:a="'.$A_.'"><a:graphicData uri="'.$PIC.'">'
        .'<pic:pic xmlns:pic="'.$PIC.'"><pic:nvPicPr><pic:cNvPr id="'.$id.'" name="图'.$id.'"/><pic:cNvPicPr/></pic:nvPicPr>'
        .'<pic:blipFill><a:blip r:embed="'.$rid.'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
        .'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'.$cx.'" cy="'.$cy.'"/></a:xfrm>'
        .'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
        .'</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';
      my $picp = '<w:p><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/><w:rPr><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:pPr><w:r><w:rPr><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/></w:rPr>'.$dpr.'</w:r></w:p>';
      my $capp = length($cap)? para_center("（图：$cap)") : '';
      return $picp.$capp;
    };
    if($@ || !$drawing){ $drawing=''; }   # 导入失败 → 降级
  }
  if($drawing){ return $drawing; }
  # 降级占位框：说明文字 + 链接，方便手动插图
  my $desc = length($cap)?$cap:'（此题含图，请手动插入）';
  my $src  = $is_url ? $img : $img;
  my $hint = length($link)? "插入图片：$link" : "图片文件：$src";
  my $bdr='<w:pBdr><w:top w:val="single" w:sz="6" w:space="2" w:color="999999"/><w:left w:val="single" w:sz="6" w:space="2" w:color="999999"/><w:bottom w:val="single" w:sz="6" w:space="2" w:color="999999"/><w:right w:val="single" w:sz="6" w:space="2" w:color="999999"/></w:pBdr>';
  my $ppr='<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/>'.$bdr.'（图注）<w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:pPr>';
  # 去掉上面误插入的文本，保持纯 pPr
  $ppr='<w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/>'.$bdr.'<w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:pPr>';
  my $run='<w:r><w:rPr><w:i/><w:sz w:val="18"/><w:szCs w:val="18"/><w:lang w:eastAsia="zh-CN"/></w:rPr><w:t xml:space="preserve">'.esc("[图片占位] $desc　$hint").'</w:t></w:r>';
  return '<w:p>'.$ppr.$run.'</w:p>';
}

# ---------- 4) build body ----------
my $body='';
# —— 第一节：单栏（标题 / 姓名栏 / 答题卡）——
$body.=para_title($TITLE//'');
$body.=para_subtitle($SUBTITLE) if defined $SUBTITLE && length $SUBTITLE;
$body.=para_nameline($NAMELINE);          # 姓名/班级/日期：行高 2 倍
$body.=answer_table();                     # 答题卡（固定覆盖到 16）
$body.=sect_para(1,'continuous');   # 结束“单栏首节”，答题卡下方紧接题目（同页）开始两栏

# —— 第二节：两栏（题目区）—— sectPr 的 w:type 管“本节从哪开始”：设 continuous → 题目紧接答题卡、同页
my $n=0;
for my $q (@Q){
  $n++;
  $body.=para_song("$n．$q->{stem}");
  for my $it (@{$q->{items}//[]}){ $body.=para_item($it); }        # 组合题①②③④各占一行
  $body.=image_para($q);                                          # 图片自占一行（在题干/题肢后、选项前）
  my @L=('A','B','C','D'); my @v=($q->{a},$q->{b},$q->{c},$q->{d});
  my $mode=$q->{mode};
  unless(defined $mode){
    my $mw=0; for my $o (@v){ my $d=disp_w($o); $mw=$d if $d>$mw; }
    $mode = ($mw<=$PAIRMAX) ? 'pair' : 'line';                     # 自动：短则成对，长则各一行
  }
  if($mode eq 'pair'){
    $body.=para_pair("A．",$v[0],"B．",$v[1]);
    $body.=para_pair("C．",$v[2],"D．",$v[3]);
  } else { $body.=para_song("$L[$_]．$v[$_]") for 0..3; }
  $body.=para_gap() if $n < $N;                                   # 各选择题之间空 1 行
}
$body.=sect_para(2,'continuous');   # 题目节起始 continuous → 紧接答题卡同页，不另起一页

# —— 第三节：单栏（参考答案与解析，不限页数）——
$body.=para_heading('参考答案与解析');
my @ans=map{$_->{ans}} @Q; my @grp;
for(my $i=0;$i<$N;$i+=4){ my $to=($i+3<$N-1)?$i+3:$N-1; push @grp, ($i+1)."—".($to+1)." ".join(' ',@ans[$i..$to]); }
my $line1=join('　　',@grp[0..($#grp<1?$#grp:1)]);
my $line2=@grp>2?join('　　',@grp[2..$#grp]):'';
$body.='<w:p>'.$PPR.run_def("答案速查：$line1").'<w:r><w:rPr><w:sz w:val="'.$SZ.'"/><w:szCs w:val="'.$SZ.'"/><w:lang w:eastAsia="zh-CN"/></w:rPr><w:br/><w:t xml:space="preserve">'.esc('　　　　　'.$line2).'</w:t></w:r></w:p>';
my $m=0;
for my $q (@Q){ $m++; $body.=para_bold("$m．$q->{ans}　$q->{know}"); $body.=para_def($q->{exp}); }
$body.=para_def($MING) if defined $MING && length $MING;

my $sect = mk_sect(1,'');   # 末节（解析）单栏
my $xml=$prefix.$body.$sect.'</w:body></w:document>';
{ open(my $of,'>:encoding(UTF-8)',$srcdoc) or die "write document.xml: $!"; print $of $xml; close $of; }  # 必须 UTF-8 编码写回

# ---------- 版面估算（仅供参考，帮助是否缩字号到 2 页内）----------
my $cjkperline = int($colW2/210) || 20;
my $est_lines=0;
for my $q (@Q){
  $est_lines += ceil((2+disp_w($q->{stem})/2)/$cjkperline);
  $est_lines += scalar(@{$q->{items}//[]});
  $est_lines += (defined $q->{image} && length $q->{image})?2:0;
  my $mode=$q->{mode}; my @v=($q->{a},$q->{b},$q->{c},$q->{d});
  unless(defined $mode){ my $mw=0; for my $o (@v){ my $d=disp_w($o); $mw=$d if $d>$mw; } $mode=($mw<=$PAIRMAX)?'pair':'line'; }
  if($mode eq 'pair'){ $est_lines+=2; }
  else { for my $o (@v){ $est_lines += ceil(disp_w($o)/2/$cjkperline)||1; } }
  $est_lines += 0.6;
}
my $est_pages_q = $est_lines/($linesPerCol*2);   # 仅题目区的两栏页数
# 页首（标题+副标题+姓名行+答题卡）占用整页单栏行数
my $groups = ceil($BOXN/$cols);
my $header_lines = 1 + ((defined $SUBTITLE && length $SUBTITLE)?1:0) + 2 + $groups*(1 + $ANSH/$linePitch);
# 答题卡+题目 合并页数：第1页去掉页首后剩 (linesPerCol-header_lines) 高、按两栏放题，后续每页 2*linesPerCol 行
my $cap_page1 = 2*($linesPerCol - $header_lines); $cap_page1 = 0 if $cap_page1 < 0;
my $rest = $est_lines - $cap_page1;
my $est_pages = ($rest <= 0) ? 1 : (1 + ceil($rest/(2*$linesPerCol)));

# ---------- 5) repackage (IO::Compress::Zip OO + newStream) ----------
my @files;
find(sub{return unless -f $_; my $full=$File::Find::name; (my $rel=$full)=~s{^\Q$work\E/}{}; push @files,[$full,$rel];},$work);
my %prio=('[Content_Types].xml'=>0,'_rels/.rels'=>1);
@files=sort{ my $pa=exists$prio{$a->[1]}?$prio{$a->[1]}:5; my $pb=exists$prio{$b->[1]}?$prio{$b->[1]}:5; $pa<=>$pb or $a->[1] cmp $b->[1]; }@files;
my $z=IO::Compress::Zip->new($out,Name=>$files[0][1],Method=>ZIP_CM_DEFLATE,Zip64=>0,TextFlag=>0) or die "zip init: $ZipError";
$z->print(slurp($files[0][0]));
for my $i (1..$#files){ $z->newStream(Name=>$files[$i][1],Method=>ZIP_CM_DEFLATE,Zip64=>0,TextFlag=>0) or die "newStream: $ZipError"; $z->print(slurp($files[$i][0])); }
$z->close;

# ---------- 6) self-check (tag balance) ----------
my $s=$xml; $s=~s/<\?[^>]*\?>//g; my @st; my $ok=1;
while($s=~/<(\/?)([A-Za-z0-9:_.-]+)([^>]*?)(\/?)>/g){ my($c,$nm,$sc)=($1,$2,$4); next if $sc eq '/';
  if($c eq '/'){my $t=pop @st; if(!defined $t||$t ne $nm){$ok=0;last;}} else{push @st,$nm;} }
$ok=0 if @st;
printf "OK: %s  (questions=%d, answerbox=%d, entries=%d, images=%d, xml_wellformed=%s)\n", $out,$N,$BOXN,scalar(@files),scalar(@IMGQ),($ok?"yes":"NO");
printf "   layout: 题目两栏 页宽=%d 栏宽=%d twips 每栏≈%d行/页 | 答题卡+题目估算≈%.1f页(题目区单栏计%.1f页) | 目标≤2页,超则用更小 --sz 重跑\n", $pgW,$colW2,$linesPerCol,$est_pages,$est_pages_q;
print "WARN: 答题卡+题目估算超过 2 页——建议 --sz 18 重跑\n" if $est_pages > 2;
print "WARN: xml tag balance failed\n" unless $ok;
